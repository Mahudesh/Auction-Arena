import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
import {
  Firestore,
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  collectionData,
  deleteDoc,
  doc,
  docData,
  getDoc,
  getDocs,
  or,
  query,
  serverTimestamp,
  updateDoc,
  where,
  writeBatch,
} from '@angular/fire/firestore';
import { Observable, map } from 'rxjs';

import { AuthService } from './auth.service';
import { JoinResult, Space, SpaceVisibility } from '../../models/space.model';

@Injectable({ providedIn: 'root' })
export class SpaceService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);

  /** Reference to the top-level `spaces` collection. */
  private readonly spacesRef = collection(this.firestore, 'spaces');

  /**
   * LIVE stream of spaces the given user belongs to.
   * Query: `where('members', 'array-contains', uid)` — Firestore can match a
   * value INSIDE an array field. Re-emits in real time as the user joins/leaves.
   */
  mySpaces(uid: string): Observable<Space[]> {
    return runInInjectionContext(this.injector, () => {
      const q = query(
        this.spacesRef,
        or(
          where('members', 'array-contains', uid),
          where('banned', 'array-contains', uid)
        )
      );
      return (collectionData(q, { idField: 'id' }) as Observable<Space[]>).pipe(
        map((spaces) => this.sortByNewest(spaces)),
      );
    });
  }

  /**
   * LIVE stream of all PUBLIC spaces (for Discover).
   * Query: `where('visibility', '==', 'public')` — a simple equality filter.
   */
  publicSpaces(): Observable<Space[]> {
    return runInInjectionContext(this.injector, () => {
      const q = query(this.spacesRef, where('visibility', '==', 'public'));
      return (collectionData(q, { idField: 'id' }) as Observable<Space[]>).pipe(
        map((spaces) => this.sortByNewest(spaces)),
      );
    });
  }

  /** LIVE stream of a single space document (or undefined if it doesn't exist). */
  getSpace(spaceId: string): Observable<Space | undefined> {
    return runInInjectionContext(this.injector, () => {
      const ref = doc(this.firestore, 'spaces', spaceId);
      return docData(ref, { idField: 'id' }) as Observable<Space | undefined>;
    });
  }

  /** Creates a space owned by the current user; returns its join code. */
  async createSpace(
    name: string,
    visibility: SpaceVisibility,
    bidTimer: number = 20,
    maxBudget: number = 12000
  ): Promise<string> {
    const user = this.auth.currentUser();
    if (!user) {
      throw new Error('You must be signed in to create a space.');
    }

    const joinCode = this.generateJoinCode();
    await addDoc(this.spacesRef, {
      name: name.trim(),
      visibility,
      createdBy: user.uid,
      createdByName: user.displayName ?? 'Anonymous',
      createdByEmail: user.email ?? '',
      joinCode,
      members: [user.uid], // creator is the first member
      createdAt: serverTimestamp(),
      bidTimer,
      maxBudget,
      banned: [], // initialize empty banned list
    });

    return joinCode;
  }

  /**
   * Adds the current user to a PUBLIC space (used by the Discover "Join" button).
   * `arrayUnion` adds the uid to `members` only if it isn't already there —
   * no need to read the array first, and it's safe against race conditions.
   */
  async joinSpace(spaceId: string): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) {
      throw new Error('You must be signed in to join an auction room.');
    }
    const ref = doc(this.firestore, 'spaces', spaceId);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const spaceData = snap.data() as Space;
      if (spaceData.banned && spaceData.banned.includes(user.uid)) {
        throw new Error('You have been banned from this auction room.');
      }
      if (spaceData.members && spaceData.members.length >= 5) {
        throw new Error('This auction room has reached its maximum capacity of 5 members.');
      }
    }
    await updateDoc(ref, { members: arrayUnion(user.uid) });
  }

  /**
   * Finds a space by its join code and joins it.
   * Uses a ONE-OFF read (`getDocs`) — we just need the doc once, not a live
   * listener — then `arrayUnion` to add the user.
   *
   * Returns a distinct status so the UI can tell the user what happened:
   * - 'not-found' : no space matches the code
   * - 'already'   : the user is already a member (arrayUnion would be a no-op)
   * - 'joined'    : the user was just added
   * - 'full'      : the space already has 5 members
   */
  async joinByCode(code: string): Promise<JoinResult> {
    const user = this.auth.currentUser();
    if (!user) {
      throw new Error('You must be signed in to join an auction room.');
    }

    const normalized = code.trim().toUpperCase();
    const q = query(this.spacesRef, where('joinCode', '==', normalized));
    const snapshot = await getDocs(q);

    if (snapshot.empty) {
      return { status: 'not-found' };
    }

    const match = snapshot.docs[0];
    const space = match.data() as Omit<Space, 'id'>;

    if (space.banned && space.banned.includes(user.uid)) {
      return { status: 'banned' };
    }

    if (space.members.includes(user.uid)) {
      return { status: 'already', spaceId: match.id, name: space.name };
    }

    if (space.members && space.members.length >= 5) {
      return { status: 'full', name: space.name };
    }

    await updateDoc(match.ref, { members: arrayUnion(user.uid) });
    return { status: 'joined', spaceId: match.id, name: space.name };
  }

  /** Removes the current user from a space's members (used by "Leave space"). */
  async leaveSpace(spaceId: string): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) {
      throw new Error('You must be signed in to leave a space.');
    }
    const ref = doc(this.firestore, 'spaces', spaceId);
    await updateDoc(ref, { members: arrayRemove(user.uid) });
  }

  /**
   * Deletes a space AND its announcements.
   *
   * Firestore does NOT cascade — deleting a document leaves its subcollections
   * orphaned. So we read every announcement and delete them first, then delete
   * the space itself. (In production with many docs you'd do this server-side
   * in batches via a Cloud Function; for this app a client loop is fine.)
   */
  async deleteSpace(spaceId: string): Promise<void> {
    const announcementsRef = collection(this.firestore, 'spaces', spaceId, 'announcements');
    const snapshot = await getDocs(announcementsRef);
    await Promise.all(snapshot.docs.map((d) => deleteDoc(d.ref)));
    await deleteDoc(doc(this.firestore, 'spaces', spaceId));
  }

  /** Bans a user, evicts their participant document, and releases their purchased players. */
  async banUser(spaceId: string, uid: string): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    
    // 1. Remove from members list and add to banned list in the space doc
    await updateDoc(spaceRef, {
      members: arrayRemove(uid),
      banned: arrayUnion(uid)
    });

    // 2. Delete the user's participant profile
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, uid);
    await deleteDoc(pRef);

    // 3. Reset any players bought by this participant back to UNSOLD
    const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
    const q = query(playersRef, where('soldTo', '==', uid));
    const playersSnap = await getDocs(q);

    const batch = writeBatch(this.firestore);
    playersSnap.docs.forEach((d) => {
      batch.update(d.ref, {
        status: 'UNSOLD',
        soldTo: null,
        soldPrice: null
      });
    });

    // 4. If they held the current highest bid, reset the current bid to the player's base price
    const spaceSnap = await getDoc(spaceRef);
    if (spaceSnap.exists()) {
      const spaceData = spaceSnap.data();
      if (spaceData['currentBidderId'] === uid && spaceData['currentPlayerId']) {
        const currentPlayerId = spaceData['currentPlayerId'];
        const playerRef = doc(this.firestore, `spaces/${spaceId}/players`, currentPlayerId);
        const playerSnap = await getDoc(playerRef);
        const basePrice = playerSnap.exists() ? (playerSnap.data()?.[ 'basePrice' ] || 20) : 20;

        batch.update(spaceRef, {
          currentBid: basePrice,
          currentBidderId: null,
          currentBidderName: null,
          currentBidderTeamId: null
        });
      }
    }

    await batch.commit();
  }

  /** Newest-first sort done in memory (avoids needing a composite index for now). */
  private sortByNewest(spaces: Space[]): Space[] {
    return [...spaces].sort(
      (a, b) => (b.createdAt?.toMillis() ?? 0) - (a.createdAt?.toMillis() ?? 0),
    );
  }

  /** Six uppercase alphanumeric characters, ambiguous ones (0/O/1/I) removed. */
  private generateJoinCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += alphabet.charAt(Math.floor(Math.random() * alphabet.length));
    }
    return code;
  }
}
