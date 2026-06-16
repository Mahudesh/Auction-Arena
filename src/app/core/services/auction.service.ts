import { Injectable, inject } from '@angular/core';
import {
  Firestore,
  collection,
  collectionData,
  doc,
  docData,
  writeBatch,
  runTransaction,
  query,
  Timestamp,
  deleteDoc,
  where,
  getDocs,
  getDoc,
  setDoc
} from '@angular/fire/firestore';
import { Observable, from, switchMap, map } from 'rxjs';
import { AuthService } from './auth.service';
import { AuctionPlayer, AuctionParticipant } from '../../models/auction.model';

@Injectable({ providedIn: 'root' })
export class AuctionService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(AuthService);

  // --- Static player data cache (loaded once from CDN) ---
  private staticPlayersCache: AuctionPlayer[] | null = null;
  private staticPlayersPromise: Promise<AuctionPlayer[]> | null = null;

  /**
   * Loads the full 630-player list from the static JSON file (served by CDN).
   * Cached in memory — only fetched once per app session.
   */
  private loadStaticPlayers(): Promise<AuctionPlayer[]> {
    if (this.staticPlayersCache) return Promise.resolve(this.staticPlayersCache);
    if (this.staticPlayersPromise) return this.staticPlayersPromise;

    this.staticPlayersPromise = fetch('/data/players.json')
      .then(res => {
        if (!res.ok) throw new Error('Could not load players.json');
        return res.json();
      })
      .then((list: AuctionPlayer[]) => {
        this.staticPlayersCache = list;
        return list;
      });

    return this.staticPlayersPromise;
  }

  /**
   * Simplified seeding — no longer writes 630 player docs to Firestore.
   * Just flips the space status to LIVE so the auction can begin.
   * Static player data is served from the local JSON file via CDN.
   */
  async seedAuctionPlayers(spaceId: string): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const batch = writeBatch(this.firestore);

    batch.update(spaceRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      biddingEndTime: null,
      auctionStatus: 'LIVE',
      recentBids: []
    });

    await batch.commit();
  }

  /** Reset all auction state — only deletes the sparse player docs that exist */
  async resetAuction(spaceId: string): Promise<void> {
    const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
    const playersSnapshot = await getDocs(query(playersRef));

    const participantsRef = collection(this.firestore, `spaces/${spaceId}/participants`);
    const participantsSnapshot = await getDocs(query(participantsRef));

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const spaceSnap = await getDoc(spaceRef);
    const spaceData = spaceSnap.exists() ? spaceSnap.data() : null;
    const maxBudget = spaceData?.['maxBudget'] || 12000;

    const batch = writeBatch(this.firestore);

    // Delete only the sparse player docs that exist (IN_PROGRESS/SOLD/UNSOLD)
    playersSnapshot.docs.forEach(d => batch.delete(d.ref));

    // Reset budgets for participants
    participantsSnapshot.docs.forEach(d => {
      batch.update(d.ref, { budget: maxBudget });
    });

    // Reset space state
    batch.update(spaceRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      biddingEndTime: null,
      auctionStatus: 'WAITING',
      recentBids: []
    });

    await batch.commit();
  }

  /** Ensure participant record exists with dynamic initial budget */
  async joinAuctionAsParticipant(spaceId: string, user: { uid: string, displayName: string, photoURL: string | null }): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, user.uid);
    await runTransaction(this.firestore, async (transaction) => {
      const spaceSnap = await transaction.get(spaceRef);
      if (!spaceSnap.exists()) {
        throw new Error('Space does not exist');
      }
      const spaceData = spaceSnap.data();
      const maxBudget = spaceData?.['maxBudget'] || 12000;

      const pSnap = await transaction.get(pRef);
      if (!pSnap.exists()) {
        transaction.set(pRef, {
          uid: user.uid,
          displayName: user.displayName || 'Anonymous Team',
          photoURL: user.photoURL,
          budget: maxBudget
        });
      }
    });
  }

  /** Select IPL Franchise team for participant with race condition protection */
  async selectTeam(spaceId: string, uid: string, teamId: string, teamName: string): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, uid);

    await runTransaction(this.firestore, async (transaction) => {
      const spaceSnap = await transaction.get(spaceRef);
      if (!spaceSnap.exists()) {
        throw new Error('Space does not exist');
      }
      
      const spaceData = spaceSnap.data();
      const members = (spaceData['members'] as string[]) || [];

      // Fetch all participant docs for all space members to verify team uniqueness
      const participantSnaps = await Promise.all(
        members.map(memberUid => {
          const ref = doc(this.firestore, `spaces/${spaceId}/participants`, memberUid);
          return transaction.get(ref);
        })
      );

      // Check if any other participant has already claimed this team
      for (const snap of participantSnaps) {
        if (snap.exists() && snap.id !== uid) {
          const data = snap.data();
          if (data['teamId'] === teamId) {
            throw new Error(`The team "${teamName}" has already been claimed by another manager.`);
          }
        }
      }

      const pSnap = await transaction.get(pRef);
      if (!pSnap.exists()) {
        throw new Error('Participant profile not found');
      }
      
      const rawName = pSnap.data()['displayName'] || 'Bidder';
      const cleanName = rawName.split(' (')[0];
      transaction.update(pRef, {
        teamId: teamId,
        teamName: teamName,
        displayName: `${cleanName} (${teamId})`
      });
    });
  }

  /**
   * Watch auctioned players (sparse collection) and merge with static JSON.
   *
   * Returns the full 630-player array with live status updates from Firestore
   * overlaid on top of the static JSON data. Only players that have been
   * put on the block (IN_PROGRESS / SOLD / UNSOLD) exist in Firestore.
   * All other players are UNBIDDEN and come from the local JSON file.
   *
   * Cost: only N reads where N = number of auctioned players (not 630).
   */
  watchPlayers(spaceId: string): Observable<AuctionPlayer[]> {
    const ref = collection(this.firestore, `spaces/${spaceId}/players`);
    const firestoreStream$ = collectionData(ref, { idField: 'id' }) as Observable<AuctionPlayer[]>;

    return from(this.loadStaticPlayers()).pipe(
      switchMap(staticPlayers =>
        firestoreStream$.pipe(
          map(firestorePlayers => {
            if (staticPlayers.length === 0) return [];

            // Build a lookup map of Firestore updates by player ID
            const updateMap = new Map(firestorePlayers.map(p => [p.id, p]));

            // Merge: overlay Firestore data on top of static JSON data
            return staticPlayers.map(player => {
              const update = updateMap.get(player.id);
              if (update) {
                // This player was auctioned — merge static + dynamic
                return { ...player, ...update };
              }
              // This player is still UNBIDDEN — use JSON as-is
              return player;
            });
          })
        )
      )
    );
  }

  /** Watch all participants subcollection */
  watchParticipants(spaceId: string): Observable<AuctionParticipant[]> {
    const ref = collection(this.firestore, `spaces/${spaceId}/participants`);
    return collectionData(ref, { idField: 'uid' }) as Observable<AuctionParticipant[]>;
  }



  /** 
   * Transaction safe bid execution.
   * Solves race conditions by verifying states before committing updates.
   */
  async placeBid(spaceId: string, playerId: string, targetBid: number): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const participantRef = doc(this.firestore, `spaces/${spaceId}/participants`, user.uid);

    await runTransaction(this.firestore, async (transaction) => {
      const spaceSnap = await transaction.get(spaceRef);
      const participantSnap = await transaction.get(participantRef);

      if (!spaceSnap.exists()) throw new Error('Space does not exist');
      if (!participantSnap.exists()) throw new Error('You are not registered as a bidding participant');

      const spaceData = spaceSnap.data();
      const participantData = participantSnap.data() as AuctionParticipant;

      // 1. Verify player is currently active
      if (spaceData['currentPlayerId'] !== playerId) {
        throw new Error('This player is not currently active for bidding.');
      }

      // 2. Verify bidding window is open
      const biddingEndTime = spaceData['biddingEndTime'];
      if (!biddingEndTime || biddingEndTime.toMillis() < Date.now()) {
        throw new Error('Bidding has ended for this player.');
      }

      // 3. Verify user is not already the highest bidder
      if (spaceData['currentBidderId'] === user.uid) {
        throw new Error('You are already holding the highest bid.');
      }

      const currentBid = spaceData['currentBid'] || 0;
      const currentBidderId = spaceData['currentBidderId'];

      if (currentBidderId === null) {
        // First bid: targetBid must be at least currentBid (basePrice)
        if (targetBid < currentBid) {
          throw new Error('Bid must be at least the base price.');
        }
      } else {
        // Subsequent bids: targetBid must be strictly greater than currentBid
        if (targetBid <= currentBid) {
          throw new Error('Someone else placed a higher or equal bid. Please bid again.');
        }
      }

      const newBid = targetBid;

      // 4. Verify participant budget
      if (newBid > participantData.budget) {
        throw new Error('Insufficient budget to place this bid.');
      }

      // 5. Reset timer to custom bidTimer on every single bid
      const timerSec = spaceData['currentBidTimer'] ?? spaceData['bidTimer'] ?? 20;
      const now = Date.now();
      const newEndTime = Timestamp.fromMillis(now + (timerSec * 1000));

      // 6. Build new bid log entry
      const newBidLog = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        playerId: playerId,
        playerName: spaceData['currentPlayerName'] || 'Player',
        bidderId: user.uid,
        bidderName: user.displayName || 'Bidder',
        bidderTeamId: participantData.teamId || null,
        amount: newBid,
        timestamp: Timestamp.now()
      };

      // 7. Append to recentBids array (keep last 30)
      const currentBids = (spaceData['recentBids'] as any[]) || [];
      const updatedBids = [newBidLog, ...currentBids].slice(0, 30);

      // 8. Update Space Document with bid info + inline bid log
      transaction.update(spaceRef, {
        currentBid: newBid,
        currentBidderId: user.uid,
        currentBidderName: participantData.teamId ? `${user.displayName} (${participantData.teamId})` : (user.displayName || 'Bidder'),
        currentBidderTeamId: participantData.teamId || null,
        biddingEndTime: newEndTime,
        recentBids: updatedBids
      });
    });
  }

  /**
   * Put player on block, update space and start timer.
   * Uses set() instead of update() because player docs are sparse —
   * they don't pre-exist in Firestore until they're put on the block.
   */
  async startPlayerAuction(spaceId: string, player: AuctionPlayer, durationSeconds?: number): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const playerRef = doc(this.firestore, `spaces/${spaceId}/players`, player.id);
    const spaceSnap = await getDoc(spaceRef);
    const spaceData = spaceSnap.exists() ? spaceSnap.data() : null;
    const timerSec = durationSeconds ?? spaceData?.['bidTimer'] ?? 20;

    const batch = writeBatch(this.firestore);

    // Create player doc with IN_PROGRESS status (doc may not exist yet)
    // Include basePrice so ban/reset logic can read it without needing JSON
    batch.set(playerRef, { status: 'IN_PROGRESS', basePrice: player.basePrice }, { merge: true });

    // Set space active fields
    batch.update(spaceRef, {
      currentPlayerId: player.id,
      currentPlayerName: player.name,
      currentBid: player.basePrice,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: Timestamp.fromMillis(Date.now() + timerSec * 1000),
      currentBidTimer: timerSec,
      auctionStatus: 'LIVE'
    });

    await batch.commit();
  }

  /** Complete bidding for current player (either SOLD or UNSOLD) */
  async closeAuctionStatus(spaceId: string, playerId: string, action: 'SOLD' | 'UNSOLD'): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const playerRef = doc(this.firestore, `spaces/${spaceId}/players`, playerId);

    if (action === 'UNSOLD') {
      await runTransaction(this.firestore, async (transaction) => {
        const spaceSnap = await transaction.get(spaceRef);
        if (!spaceSnap.exists()) throw new Error('Space does not exist');
        const spaceData = spaceSnap.data();

        transaction.update(playerRef, { status: 'UNSOLD' });

        // Build unsold bid log entry
        const unsoldLog = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
          playerId: playerId,
          playerName: spaceData['currentPlayerName'] || 'Player',
          bidderId: 'system_unsold',
          bidderName: 'UNSOLD',
          bidderTeamId: null,
          amount: 0,
          timestamp: Timestamp.now(),
          isUnsold: true
        };
        const currentBids = (spaceData['recentBids'] as any[]) || [];
        const updatedBids = [unsoldLog, ...currentBids].slice(0, 30);

        transaction.update(spaceRef, {
          currentPlayerId: null,
          currentPlayerName: null,
          currentBid: 0,
          currentBidderId: null,
          currentBidderName: null,
          currentBidderTeamId: null,
          biddingEndTime: null,
          recentBids: updatedBids
        });
      });

      return;
    }

    // If SOLD, update participant budget, player sold status, and space active fields
    await runTransaction(this.firestore, async (transaction) => {
      const spaceSnap = await transaction.get(spaceRef);
      if (!spaceSnap.exists()) throw new Error('Space does not exist');
      const spaceData = spaceSnap.data();

      const bidderId = spaceData['currentBidderId'];
      const finalPrice = spaceData['currentBid'];

      if (!bidderId) {
        throw new Error('No bids placed to close as SOLD');
      }

      const participantRef = doc(this.firestore, `spaces/${spaceId}/participants`, bidderId);
      const participantSnap = await transaction.get(participantRef);
      if (!participantSnap.exists()) {
        throw new Error('Highest bidder team profile not found');
      }

      const participantData = participantSnap.data() as AuctionParticipant;
      const newBudget = participantData.budget - finalPrice;

      // Update bidder budget
      transaction.update(participantRef, { budget: newBudget });

      // Set player status to SOLD
      transaction.update(playerRef, {
        status: 'SOLD',
        soldPrice: finalPrice,
        soldTo: bidderId,
        soldToName: participantData.displayName,
        soldToTeamId: participantData.teamId || null,
        soldToTeamName: participantData.teamName || null
      });

      // Build sold bid log entry
      const soldLog = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        playerId: playerId,
        playerName: spaceData['currentPlayerName'] || 'Player',
        bidderId: bidderId,
        bidderName: participantData.displayName,
        bidderTeamId: participantData.teamId || null,
        amount: finalPrice,
        timestamp: Timestamp.now(),
        isSold: true
      };
      const currentBids = (spaceData['recentBids'] as any[]) || [];
      const updatedBids = [soldLog, ...currentBids].slice(0, 30);

      // Clear space fields + update bid log
      transaction.update(spaceRef, {
        currentPlayerId: null,
        currentPlayerName: null,
        currentBid: 0,
        currentBidderId: null,
        currentBidderName: null,
        currentBidderTeamId: null,
        biddingEndTime: null,
        recentBids: updatedBids
      });
    });
  }



  /** Check if a participant record exists in Firestore */
  async checkParticipantExists(spaceId: string, uid: string): Promise<boolean> {
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, uid);
    const snap = await getDoc(pRef);
    return snap.exists();
  }

  /**
   * Remove a single participant when they leave the page.
   * Deletes player docs instead of updating to UNBIDDEN (sparse collection model).
   */
  async leaveAuction(spaceId: string, uid: string): Promise<void> {
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, uid);
    try {
      await deleteDoc(pRef);

      // Release all players bought by this participant back to the pool
      // by deleting their Firestore docs (they revert to UNBIDDEN from JSON)
      const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
      const q = query(playersRef, where('soldTo', '==', uid));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(this.firestore);
        snap.docs.forEach(d => {
          batch.delete(d.ref);
        });
        await batch.commit();
      }
    } catch (e) {
      console.warn('Error deleting participant doc on leave:', e);
    }
  }

  /**
   * Host leaves the auction: conclude the auction, preserving all data
   */
  /** Host leaves the auction: conclude the auction, preserving all data */
  async hostLeaveAuction(spaceId: string, ownerUid: string): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    await runTransaction(this.firestore, async (transaction) => {
      transaction.update(spaceRef, {
        auctionStatus: 'CONCLUDED',
        currentPlayerId: null,
        currentPlayerName: null,
        currentBid: 0,
        currentBidderId: null,
        currentBidderName: null,
        currentBidderTeamId: null,
        biddingEndTime: null,
        recentBids: []
      });
    });
  }

  /** Destroys all auction documents and resets space state when Host leaves */
  async closeAndDestroyAuction(spaceId: string): Promise<void> {
    const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
    const playersSnapshot = await getDocs(query(playersRef));

    const participantsRef = collection(this.firestore, `spaces/${spaceId}/participants`);
    const participantsSnapshot = await getDocs(query(participantsRef));

    const batch = writeBatch(this.firestore);

    // Delete sparse player docs (only auctioned players exist)
    playersSnapshot.docs.forEach(d => batch.delete(d.ref));

    // Delete participants
    participantsSnapshot.docs.forEach(d => batch.delete(d.ref));

    // Reset space state
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    batch.update(spaceRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      biddingEndTime: null,
      auctionStatus: 'WAITING',
      recentBids: []
    });

    await batch.commit();
  }

  /** Manually conclude the auction and clear active player fields */
  async endAuction(spaceId: string): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    await runTransaction(this.firestore, async (transaction) => {
      transaction.update(spaceRef, {
        auctionStatus: 'CONCLUDED',
        currentPlayerId: null,
        currentPlayerName: null,
        currentBid: 0,
        currentBidderId: null,
        currentBidderName: null,
        currentBidderTeamId: null,
        biddingEndTime: null,
        recentBids: []
      });
    });
  }

  /** Update the active bid timer setting for the space (Host only) */
  async updateBidTimer(spaceId: string, seconds: number): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    await runTransaction(this.firestore, async (transaction) => {
      const spaceSnap = await transaction.get(spaceRef);
      if (!spaceSnap.exists()) {
        throw new Error('Space does not exist');
      }
      const spaceData = spaceSnap.data();
      if (spaceData['createdBy'] !== user.uid) {
        throw new Error('Only the Space Host can adjust the bidding timer.');
      }
      transaction.update(spaceRef, { bidTimer: seconds });
    });
  }
}
