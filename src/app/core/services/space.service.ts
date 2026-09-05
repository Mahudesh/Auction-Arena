import { Injectable, Injector, inject, runInInjectionContext, NgZone } from '@angular/core';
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
  Timestamp,
} from '@angular/fire/firestore';
import { Observable, combineLatest, map } from 'rxjs';
import { getDatabase, ref as rtdRef, update as rtdUpdate, onValue, set as rtdSet } from 'firebase/database';

import { AuthService } from './auth.service';
import { LoggerService } from './logger.service';
import { JoinResult, Space, SpaceVisibility } from '../../models/space.model';

@Injectable({ providedIn: 'root' })
export class SpaceService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly ngZone = inject(NgZone);
  private readonly logger = inject(LoggerService);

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
      const spaceRef = doc(this.firestore, 'spaces', spaceId);
      const space$ = docData(spaceRef, { idField: 'id' }) as Observable<Space | undefined>;

      // Listen to the RTD biddingState path
      const db = getDatabase();
      const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);

      const biddingState$ = new Observable<any>((subscriber) => {
        const unsubscribe = onValue(
          biddingRef,
          (snapshot) => {
            this.ngZone.run(() => {
              subscriber.next(snapshot.val());
            });
          },
          (error) => {
            console.warn('RTD biddingState read error or not initialized:', error);
            this.ngZone.run(() => {
              subscriber.next(null);
            });
          }
        );
        return () => unsubscribe();
      });

      // Combine Firestore space document and RTD biddingState
      return combineLatest([space$, biddingState$]).pipe(
        map(([space, biddingState]) => {
          if (!space) return undefined;
          if (!biddingState) return space;

          return {
            ...space,
            currentPlayerId: biddingState.currentPlayerId ?? null,
            currentPlayerName: biddingState.currentPlayerName ?? null,
            currentBid: biddingState.currentBid ?? 0,
            currentBidderId: biddingState.currentBidderId ?? null,
            currentBidderName: biddingState.currentBidderName ?? null,
            currentBidderTeamId: biddingState.currentBidderTeamId ?? null,
            biddingEndTime: biddingState.biddingEndTime
              ? Timestamp.fromMillis(biddingState.biddingEndTime)
              : null,
            currentBidTimer: biddingState.currentBidTimer ?? null,
            recentBids: (biddingState.recentBids || []).map((bid: any) => ({
              ...bid,
              timestamp: bid.timestamp ? Timestamp.fromMillis(bid.timestamp) : Timestamp.now(),
            })),
            rtm: biddingState.rtm ?? null,
          };
        })
      );
    });
  }  /** Creates a space owned by the current user; returns its join code. */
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

    this.logger.logEvent('space_created', {
      name: name.trim(),
      visibility,
      maxBudget,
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
      if (spaceData.auctionStatus === 'CONCLUDED') {
        throw new Error('This auction has already concluded.');
      }
      if (spaceData.members && spaceData.members.length >= 10) {
        throw new Error('This auction room has reached its maximum capacity of 10 members.');
      }
    }
    await updateDoc(ref, { members: arrayUnion(user.uid) });
    this.logger.logEvent('space_joined', {
      spaceId,
      method: 'discover',
    });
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

    if (space.auctionStatus === 'CONCLUDED') {
      return { status: 'completed', name: space.name, spaceId: match.id };
    }

    if (space.members && space.members.length >= 10) {
      return { status: 'full', name: space.name };
    }

    await updateDoc(match.ref, { members: arrayUnion(user.uid) });
    this.logger.logEvent('space_joined', {
      spaceId: match.id,
      method: 'code',
      code: normalized,
    });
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
    this.logger.logEvent('space_left', { spaceId });
  }

  /**
   * Deletes a space AND its announcements.
   */
  async deleteSpace(spaceId: string): Promise<void> {
    const announcementsRef = collection(this.firestore, 'spaces', spaceId, 'announcements');
    const snapshot = await getDocs(announcementsRef);
    await Promise.all(snapshot.docs.map((d) => deleteDoc(d.ref)));
    await deleteDoc(doc(this.firestore, 'spaces', spaceId));

    // Delete in RTD
    const db = getDatabase();
    try {
      await Promise.all([
        rtdSet(rtdRef(db, `spaces/${spaceId}/biddingState`), null),
        rtdSet(rtdRef(db, `spaces/${spaceId}/acceleratePicks`), null)
      ]);
    } catch (err) {
      console.warn('Failed to delete space in Realtime Database:', err);
    }
    this.logger.logEvent('space_deleted', { spaceId });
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
    let shouldResetRtd = false;
    let basePrice = 20;
    const spaceSnap = await getDoc(spaceRef);
    if (spaceSnap.exists()) {
      const spaceData = spaceSnap.data();
      if (spaceData['currentBidderId'] === uid && spaceData['currentPlayerId']) {
        const currentPlayerId = spaceData['currentPlayerId'];
        const playerRef = doc(this.firestore, `spaces/${spaceId}/players`, currentPlayerId);
        const playerSnap = await getDoc(playerRef);
        basePrice = playerSnap.exists() ? (playerSnap.data()?.[ 'basePrice' ] || 20) : 20;

        batch.update(spaceRef, {
          currentBid: basePrice,
          currentBidderId: null,
          currentBidderName: null,
          currentBidderTeamId: null
        });
        shouldResetRtd = true;
      }
    }

    await batch.commit();

    if (shouldResetRtd) {
      const db = getDatabase();
      const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
      try {
        await rtdUpdate(biddingRef, {
          currentBid: basePrice,
          currentBidderId: null,
          currentBidderName: null,
          currentBidderTeamId: null
        });
      } catch (err) {
        console.warn('Failed to update RTD biddingState on ban:', err);
      }
    }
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
