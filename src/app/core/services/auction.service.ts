import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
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
  setDoc,
  updateDoc
} from '@angular/fire/firestore';
import { Observable, from, switchMap, map } from 'rxjs';
import { getDatabase, ref as rtdRef, set as rtdSet, get as rtdGet, remove as rtdRemove, update as rtdUpdate, onValue, runTransaction as runRtdTransaction, push as rtdPush, serverTimestamp } from 'firebase/database';
import { AuthService } from './auth.service';
import { LoggerService } from './logger.service';
import { AuctionPlayer, AuctionParticipant, AcceleratePick, ChatMessage, RtmState } from '../../models/auction.model';

@Injectable({ providedIn: 'root' })
export class AuctionService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);
  private readonly logger = inject(LoggerService);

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

    // Clear RTD
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    await rtdSet(biddingRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: null,
      recentBids: []
    });

    this.logger.logEvent('auction_started', { spaceId });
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

    // Reset budgets and RTM card usage for participants
    participantsSnapshot.docs.forEach(d => {
      batch.update(d.ref, { budget: maxBudget, rtmCardsUsed: 0, rtmUncappedIndianUsed: 0 });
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
      recentBids: [],
      acceleratePhase: null,
      acceleratedPlayerIds: null
    });

    await batch.commit();

    // Clear RTD
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    await rtdSet(biddingRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: null,
      recentBids: []
    });
    await rtdRemove(rtdRef(db, `spaces/${spaceId}/acceleratePicks`));
  }

  /** Ensure participant record exists with dynamic initial budget */
  async joinAuctionAsParticipant(spaceId: string, user: { uid: string, displayName: string, photoURL: string | null }): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, user.uid);

    // Fetch the space config (maxBudget) outside the transaction to avoid lock contention on the space doc
    const spaceSnap = await runInInjectionContext(this.injector, () => getDoc(spaceRef));
    if (!spaceSnap.exists()) {
      throw new Error('Space does not exist');
    }
    const spaceData = spaceSnap.data();
    const maxBudget = spaceData?.['maxBudget'] || 12000;

    await runInInjectionContext(this.injector, () => runTransaction(this.firestore, async (transaction) => {
      const pSnap = await transaction.get(pRef);
      if (!pSnap.exists()) {
        transaction.set(pRef, {
          uid: user.uid,
          displayName: user.displayName || 'Anonymous Team',
          photoURL: user.photoURL,
          budget: maxBudget,
          rtmCardsUsed: 0,
          rtmUncappedIndianUsed: 0
        });
      }
    }));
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
  async placeBid(
    spaceId: string,
    playerId: string,
    targetBid: number,
    myBudget: number,
    myTeamId: string | null
  ): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);

    let abortReason: string | null = null;

    try {
      const result = await runRtdTransaction(biddingRef, (currentData) => {
        if (!currentData) {
          abortReason = 'No active auction state found.';
          return;
        }

        // 1. Verify player is currently active
        if (currentData.currentPlayerId !== playerId) {
          abortReason = 'This player is not currently active for bidding.';
          return;
        }

        // 2. Verify bidding window is open
        const biddingEndTime = currentData.biddingEndTime;
        if (!biddingEndTime || biddingEndTime < Date.now()) {
          abortReason = 'Bidding has ended for this player.';
          return;
        }

        // 3. Verify user is not already the highest bidder
        if (currentData.currentBidderId === user.uid) {
          abortReason = 'You are already holding the highest bid.';
          return;
        }

        const currentBid = currentData.currentBid || 0;
        const currentBidderId = currentData.currentBidderId;

        if (!currentBidderId) {
          // First bid: targetBid must be at least currentBid (basePrice)
          if (targetBid < currentBid) {
            abortReason = 'Bid must be at least the base price.';
            return;
          }
        } else {
          // Subsequent bids: targetBid must be strictly greater than currentBid
          if (targetBid <= currentBid) {
            abortReason = 'Someone else placed a higher or equal bid. Please bid again.';
            return;
          }
        }

        // 4. Verify participant budget
        if (targetBid > myBudget) {
          abortReason = 'Insufficient budget to place this bid.';
          return;
        }

        // 5. Reset timer to custom bidTimer on every single bid
        const timerSec = currentData.currentBidTimer ?? 20;
        const newEndTime = Date.now() + (timerSec * 1000);

        // 6. Build new bid log entry
        const newBidLog = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
          playerId: playerId,
          playerName: currentData.currentPlayerName || 'Player',
          bidderId: user.uid,
          bidderName: myTeamId ? `${user.displayName} (${myTeamId})` : (user.displayName || 'Bidder'),
          bidderTeamId: myTeamId || null,
          amount: targetBid,
          timestamp: Date.now()
        };

        // 7. Append to recentBids array (keep last 30)
        const currentBids = currentData.recentBids || [];
        const updatedBids = [newBidLog, ...currentBids].slice(0, 30);

        // 8. Update state
        return {
          ...currentData,
          currentBid: targetBid,
          currentBidderId: user.uid,
          currentBidderName: myTeamId ? `${user.displayName} (${myTeamId})` : (user.displayName || 'Bidder'),
          currentBidderTeamId: myTeamId || null,
          biddingEndTime: newEndTime,
          recentBids: updatedBids
        };
      });

      if (!result.committed) {
        throw new Error(abortReason || 'Bid transaction aborted.');
      }
    } catch (error: any) {
      throw new Error(error.message);
    }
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

    // Sync to RTD!
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    await rtdSet(biddingRef, {
      currentPlayerId: player.id,
      currentPlayerName: player.name,
      currentBid: player.basePrice,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: Date.now() + timerSec * 1000,
      currentBidTimer: timerSec,
      recentBids: [] // reset recent bids for this player
    });

    this.logger.logEvent('player_on_block', {
      spaceId,
      playerId: player.id,
      playerName: player.name,
      basePrice: player.basePrice,
    });
  }

  async closeAuctionStatus(spaceId: string, playerId: string, action: 'SOLD' | 'UNSOLD'): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const playerRef = doc(this.firestore, `spaces/${spaceId}/players`, playerId);
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);

    const [spaceSnap, biddingSnap] = await Promise.all([
      getDoc(spaceRef),
      rtdGet(biddingRef)
    ]);

    if (!spaceSnap.exists()) throw new Error('Space does not exist');
    const spaceData = spaceSnap.data();

    // Security Check: Only Space Host can close the auction status
    if (spaceData['createdBy'] !== user.uid) {
      throw new Error('Only the Space Host can adjust the bidding status.');
    }

    const biddingState = biddingSnap.exists() ? biddingSnap.val() : null;
    const rtm = biddingState?.rtm as RtmState | undefined;

    // SAFETY GUARD: If an RTM flow is active or matched for this player, DO NOT execute a standard SOLD action!
    if (rtm && rtm.playerId === playerId) {
      const claimantIsWinner = (rtm.claimantUid && rtm.claimantUid === biddingState?.currentBidderId) ||
                               (rtm.claimantTeamId && rtm.claimantTeamId === biddingState?.currentBidderTeamId);
      if (action === 'SOLD' && rtm.phase !== 'RESOLVED_DECLINED' && !claimantIsWinner) {
        return; // finalizeRtmSale owns the resolution for this player
      }
    }

    if (action === 'UNSOLD') {
      // SAFETY: If there's an active RTM claim for this player, do NOT mark UNSOLD.
      // Instead, resolve the RTM direct sale at the player's base price.
      const rtm = biddingState?.rtm as RtmState | undefined;
      if (rtm && rtm.phase === 'CLAIMED' && rtm.playerId === playerId) {
        const staticPlayers = await this.loadStaticPlayers();
        const player = staticPlayers.find(p => p.id === playerId);
        const basePrice = player?.basePrice ?? 0;
        const nextRtm: RtmState = {
          ...rtm,
          phase: 'RESOLVED_MATCHED',
          winnerUid: null,
          winnerTeamId: null,
          winnerName: null,
          originalBid: basePrice,
          counterAmount: basePrice,
          counterDeadline: null,
          decisionDeadline: null,
          declineReason: null,
        };
        await rtdUpdate(biddingRef, { rtm: nextRtm });
        // finalizeRtmSale will be triggered by the host-side watcher effect
        // which picks up RESOLVED_MATCHED and commits the actual Firestore sale.
        return;
      }

      const currentBids = biddingState?.recentBids || [];
      const unsoldLog = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
        playerId: playerId,
        playerName: biddingState?.currentPlayerName || spaceData['currentPlayerName'] || 'Player',
        bidderId: 'system_unsold',
        bidderName: 'UNSOLD',
        bidderTeamId: null,
        amount: 0,
        timestamp: Date.now(),
        isUnsold: true
      };
      const updatedBids = [unsoldLog, ...currentBids].slice(0, 30);

      // Update Firestore
      await runTransaction(this.firestore, async (transaction) => {
        transaction.update(playerRef, { status: 'UNSOLD' });
        transaction.update(spaceRef, {
          currentPlayerId: null,
          currentPlayerName: null,
          currentBid: 0,
          currentBidderId: null,
          currentBidderName: null,
          currentBidderTeamId: null,
          biddingEndTime: null,
          recentBids: updatedBids.map(b => ({ ...b, timestamp: Timestamp.fromMillis(b.timestamp) }))
        });
      });

      // Update RTD
      await rtdSet(biddingRef, {
        currentPlayerId: null,
        currentPlayerName: null,
        currentBid: 0,
        currentBidderId: null,
        currentBidderName: null,
        currentBidderTeamId: null,
        biddingEndTime: null,
        recentBids: updatedBids
      });

      this.logger.logEvent('player_unsold', {
        spaceId,
        playerId,
        playerName: biddingState?.currentPlayerName || spaceData['currentPlayerName'] || 'Player'
      });

      return;
    }

    // If SOLD, update participant budget, player sold status, and space active fields
    const bidderId = biddingState?.currentBidderId;
    const finalPrice = biddingState?.currentBid;

    if (!bidderId) {
      throw new Error('No bids placed to close as SOLD');
    }

    const participantRef = doc(this.firestore, `spaces/${spaceId}/participants`, bidderId);

    const currentBids = biddingState?.recentBids || [];

    await runTransaction(this.firestore, async (transaction) => {
      const participantSnap = await transaction.get(participantRef);
      if (!participantSnap.exists()) {
        throw new Error('Highest bidder team profile not found');
      }

      const participantData = participantSnap.data() as AuctionParticipant;
      const newBudget = participantData.budget - finalPrice;

      if (newBudget < 0) {
        throw new Error(`Insufficient budget: ${participantData.displayName} has negative remaining budget.`);
      }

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
        playerName: biddingState?.currentPlayerName || spaceData['currentPlayerName'] || 'Player',
        bidderId: bidderId,
        bidderName: participantData.displayName,
        bidderTeamId: participantData.teamId || null,
        amount: finalPrice,
        timestamp: Date.now(),
        isSold: true
      };
      const updatedBids = [soldLog, ...currentBids].slice(0, 30);

      // Clear space fields + update bid log in Firestore
      transaction.update(spaceRef, {
        currentPlayerId: null,
        currentPlayerName: null,
        currentBid: 0,
        currentBidderId: null,
        currentBidderName: null,
        currentBidderTeamId: null,
        biddingEndTime: null,
        recentBids: updatedBids.map(b => ({ ...b, timestamp: Timestamp.fromMillis(b.timestamp) }))
      });

      // Update RTD
      await rtdSet(biddingRef, {
        currentPlayerId: null,
        currentPlayerName: null,
        currentBid: 0,
        currentBidderId: null,
        currentBidderName: null,
        currentBidderTeamId: null,
        biddingEndTime: null,
        recentBids: updatedBids
      });

      this.logger.logEvent('player_sold', {
        spaceId,
        playerId,
        playerName: biddingState?.currentPlayerName || spaceData['currentPlayerName'] || 'Player',
        price: finalPrice,
        buyerId: bidderId,
        buyerName: participantData.displayName,
        buyerTeamId: participantData.teamId || null
      });
    });
  }



  /** Check if a participant record exists in Firestore */
  async checkParticipantExists(spaceId: string, uid: string): Promise<boolean> {
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, uid);
    const snap = await runInInjectionContext(this.injector, () => getDoc(pRef));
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
        recentBids: [],
        acceleratePhase: null,
        acceleratedPlayerIds: null
      });
    });

    // Clear RTD
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    await rtdSet(biddingRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: null,
      recentBids: []
    });
    await rtdRemove(rtdRef(db, `spaces/${spaceId}/acceleratePicks`));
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

    // Clear RTD
    const db = getDatabase();
    try {
      await Promise.all([
        rtdSet(rtdRef(db, `spaces/${spaceId}/biddingState`), null),
        rtdRemove(rtdRef(db, `spaces/${spaceId}/acceleratePicks`)),
        rtdRemove(rtdRef(db, `spaces/${spaceId}/chats`))
      ]);
    } catch (err) {
      console.warn('Failed to clear RTD in closeAndDestroyAuction:', err);
    }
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
        recentBids: [],
        acceleratePhase: null,
        acceleratedPlayerIds: null,
      });
    });

    // Clear RTD
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    await rtdSet(biddingRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: null,
      recentBids: []
    });
    // Clean up any leftover accelerate picks and chats
    await Promise.all([
      rtdRemove(rtdRef(db, `spaces/${spaceId}/acceleratePicks`)),
      rtdRemove(rtdRef(db, `spaces/${spaceId}/chats`))
    ]);
    this.logger.logEvent('auction_concluded', { spaceId });
  }

  // ============================================================
  // === RIGHT TO MATCH (RTM) ===
  // ============================================================
  //
  // Flow: an eligible franchise (the player's `previousTeamId`) can exercise
  // RTM at any point while a player is on the block (`declareRtmIntent`).
  // Nothing else happens until bidding naturally closes. If the claimant
  // isn't the natural winner, the host transitions into a negotiation
  // (`beginRtmCounterPhase`): the winner names a final price
  // (`submitRtmCounter`), then the claimant accepts or rejects it
  // (`decideRtm`). Whoever ends up with the player pays that price. The host
  // commits the actual sale (`finalizeRtmSale`) only once resolved, mirroring
  // `closeAuctionStatus`'s security model and transaction shape exactly.
  //
  // All negotiation state lives under the same RTD `biddingState` node the
  // live bid already uses — zero extra listeners, zero extra Firestore reads
  // until the final write, and it's cleared for free the next time
  // `startPlayerAuction` overwrites the whole node.

  private static readonly RTM_MAX_CARDS = 5;
  private static readonly RTM_MAX_UNCAPPED_INDIAN = 2;
  private static readonly RTM_COUNTER_WINDOW_MS = 30000;
  private static readonly RTM_DECISION_WINDOW_MS = 30000;

  private isUncappedIndianPlayer(player: AuctionPlayer): boolean {
    return player.cappedStatus === 'Uncapped' && player.nationality === 'India';
  }

  /**
   * Pure eligibility check — no reads/writes. Used by the client to decide
   * whether to render the "Exercise RTM?" floater, and re-used server-side
   * (host-only) before any money moves.
   */
  checkRtmEligibility(
    player: AuctionPlayer,
    participants: AuctionParticipant[]
  ): { eligible: boolean; participant: AuctionParticipant | null; reason: string | null } {
    if (!player.previousTeamId) return { eligible: false, participant: null, reason: null };
    const participant = participants.find(p => p.teamId === player.previousTeamId) || null;
    if (!participant) return { eligible: false, participant: null, reason: null };

    const cardsUsed = participant.rtmCardsUsed ?? 0;
    if (cardsUsed >= AuctionService.RTM_MAX_CARDS) {
      return { eligible: false, participant, reason: 'All 5 RTM cards have already been used.' };
    }
    if (this.isUncappedIndianPlayer(player)) {
      const uncappedUsed = participant.rtmUncappedIndianUsed ?? 0;
      if (uncappedUsed >= AuctionService.RTM_MAX_UNCAPPED_INDIAN) {
        return { eligible: false, participant, reason: 'Uncapped Indian RTM sub-limit (2 of 5) already used.' };
      }
    }
    return { eligible: true, participant, reason: null };
  }

  /**
   * Claimant exercises RTM on the player currently on the block. RTD-only
   * write, guarded by an RTD transaction so a stale double-click can't
   * double-claim. Eligibility is checked by the caller (and re-checked
   * server-side later) — this just records the intent.
   */
  async declareRtmIntent(
    spaceId: string,
    playerId: string,
    claimantUid: string,
    claimantTeamId: string,
    claimantTeamName: string
  ): Promise<void> {
    const user = this.auth.currentUser();
    if (!user || user.uid !== claimantUid) throw new Error('Not signed in as this franchise.');

    // SERVER-SIDE ENFORCEMENT: Read participant's current RTM card usage from
    // Firestore before allowing the claim. This prevents any client-side bypass
    // of the 5-card / 2-uncapped-Indian limits.
    const participantRef = doc(this.firestore, `spaces/${spaceId}/participants`, claimantUid);
    const participantSnap = await getDoc(participantRef);
    if (!participantSnap.exists()) throw new Error('Participant profile not found.');
    const participant = participantSnap.data() as AuctionParticipant;

    const cardsUsed = participant.rtmCardsUsed ?? 0;
    if (cardsUsed >= AuctionService.RTM_MAX_CARDS) {
      throw new Error('All 5 RTM cards have already been used.');
    }

    // Check uncapped Indian sub-limit if applicable
    const staticPlayers = await this.loadStaticPlayers();
    const player = staticPlayers.find(p => p.id === playerId);
    if (player && this.isUncappedIndianPlayer(player)) {
      const uncappedUsed = participant.rtmUncappedIndianUsed ?? 0;
      if (uncappedUsed >= AuctionService.RTM_MAX_UNCAPPED_INDIAN) {
        throw new Error('Uncapped Indian RTM sub-limit (2 of 5) already used.');
      }
    }

    // Also verify team eligibility: the player's previousTeamId must match claimantTeamId
    if (player && player.previousTeamId !== claimantTeamId) {
      throw new Error('Your franchise is not eligible for RTM on this player.');
    }

    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    let abortReason: string | null = null;

    const result = await runRtdTransaction(biddingRef, (currentData) => {
      if (!currentData) { abortReason = 'No active auction state found.'; return; }
      if (currentData.currentPlayerId !== playerId) { abortReason = 'This player is no longer on the block.'; return; }
      if (currentData.rtm) { abortReason = 'RTM has already been exercised for this player.'; return; }

      const rtm: RtmState = {
        phase: 'CLAIMED',
        playerId,
        claimantUid,
        claimantTeamId,
        claimantTeamName,
        winnerUid: null,
        winnerTeamId: null,
        winnerName: null,
        originalBid: null,
        counterAmount: null,
        counterDeadline: null,
        decisionDeadline: null,
        declineReason: null,
      };
      return { ...currentData, rtm };
    });

    if (!result.committed) {
      throw new Error(abortReason || 'Could not exercise RTM right now.');
    }
  }

  /**
   * Host-only: the natural bidding window just closed with someone other than
   * the RTM claimant holding the highest bid. Transitions CLAIMED ->
   * COUNTER_PENDING, snapshotting the natural winner + bid, after
   * re-validating eligibility server-side (previousTeamId / cards / sub-cap)
   * so a stale or tampered claim can't block a normal sale or consume a card.
   *
   * Returns true if the negotiation actually started; false if the claim was
   * invalid (caller should fall back to a normal SOLD close).
   */
  async beginRtmCounterPhase(spaceId: string, playerId: string): Promise<boolean> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);

    const [spaceSnap, biddingSnap] = await Promise.all([getDoc(spaceRef), rtdGet(biddingRef)]);
    if (!spaceSnap.exists()) throw new Error('Space does not exist');
    const spaceData = spaceSnap.data();
    if (spaceData['createdBy'] !== user.uid) {
      throw new Error('Only the Space Host can resolve RTM.');
    }

    const biddingState = biddingSnap.exists() ? biddingSnap.val() : null;
    const rtm = biddingState?.rtm as RtmState | undefined;
    if (!rtm || rtm.phase !== 'CLAIMED' || rtm.playerId !== playerId) return false;

    const staticPlayers = await this.loadStaticPlayers();
    const player = staticPlayers.find(p => p.id === playerId);
    if (!player || player.previousTeamId !== rtm.claimantTeamId) {
      await rtdUpdate(biddingRef, { rtm: null });
      return false;
    }

    const claimantRef = doc(this.firestore, `spaces/${spaceId}/participants`, rtm.claimantUid);
    const claimantSnap = await getDoc(claimantRef);
    if (!claimantSnap.exists()) {
      await rtdUpdate(biddingRef, { rtm: null });
      return false;
    }
    const eligibility = this.checkRtmEligibility(player, [claimantSnap.data() as AuctionParticipant]);
    if (!eligibility.eligible) {
      await rtdUpdate(biddingRef, { rtm: null });
      return false;
    }

    const winnerUid = biddingState?.currentBidderId ?? null;

    // EDGE CASE 2: If the RTM claimant is ALSO the highest natural bidder, proceed as normal sale and do NOT deduct RTM card!
    if (winnerUid && winnerUid === rtm.claimantUid) {
      await rtdUpdate(biddingRef, { rtm: null });
      return false; // Host will perform standard SOLD close without deducting RTM
    }

    // If no bids were placed (winnerUid is null), RTM claim is void (no bid to match). Clear RTM and return false so host marks player UNSOLD.
    if (!winnerUid) {
      await rtdUpdate(biddingRef, { rtm: null });
      return false;
    }

    const winnerTeamId = biddingState?.currentBidderTeamId ?? null;
    const winnerName = biddingState?.currentBidderName ?? null;
    const originalBid = biddingState?.currentBid ?? 0;

    const nextRtm: RtmState = {
      ...rtm,
      phase: 'COUNTER_PENDING',
      winnerUid,
      winnerTeamId,
      winnerName,
      originalBid,
      counterDeadline: Date.now() + AuctionService.RTM_COUNTER_WINDOW_MS + 4000,
    };
    await rtdUpdate(biddingRef, { rtm: nextRtm });
    return true;
  }

  /**
   * The natural winning bidder names their final price in response to RTM.
   * RTD-only write; client validates `amount >= originalBid` and
   * `amount <= myBudget` before calling, matching `placeBid`'s trust model.
   */
  async submitRtmCounter(spaceId: string, playerId: string, amount: number): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Must be logged in to submit RTM counter');

    // SERVER-SIDE BUDGET ENFORCEMENT: Verify user has enough remaining budget before placing counter offer
    const participantRef = doc(this.firestore, `spaces/${spaceId}/participants`, user.uid);
    const participantSnap = await getDoc(participantRef);
    if (!participantSnap.exists()) throw new Error('Participant profile not found.');
    const participant = participantSnap.data() as AuctionParticipant;
    if (amount > participant.budget) {
      throw new Error(`Your counter offer (${amount.toFixed(2)} Cr) exceeds your remaining franchise budget (${participant.budget.toFixed(2)} Cr).`);
    }

    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    let abortReason: string | null = null;

    const result = await runRtdTransaction(biddingRef, (currentData) => {
      const rtm = currentData?.rtm as RtmState | undefined;
      if (!rtm || rtm.phase !== 'COUNTER_PENDING' || rtm.playerId !== playerId) {
        abortReason = 'The RTM counter window is no longer open.';
        return;
      }
      if (rtm.winnerUid !== user.uid) {
        abortReason = 'Only the winning bidder can name the RTM price.';
        return;
      }
      if (rtm.originalBid != null && amount < rtm.originalBid) {
        abortReason = 'Your price cannot be lower than your original winning bid.';
        return;
      }
      if (amount > participant.budget) {
        abortReason = 'Counter price exceeds your remaining budget.';
        return;
      }
      const nextRtm: RtmState = {
        ...rtm,
        counterAmount: amount,
        phase: 'DECISION_PENDING',
        decisionDeadline: Date.now() + AuctionService.RTM_DECISION_WINDOW_MS,
      };
      return { ...currentData, rtm: nextRtm };
    });

    if (!result.committed) {
      throw new Error(abortReason || 'Could not submit your RTM price.');
    }
  }

  /**
   * The RTM claimant accepts or rejects the winner's named price. RTD-only —
   * the actual sale is committed separately by the host in
   * `finalizeRtmSale`, which independently re-verifies budget/card limits
   * before honoring an ACCEPT, so a stale client can't itself buy a player.
   */
  async decideRtm(spaceId: string, playerId: string, decision: 'ACCEPT' | 'DECLINE'): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    if (decision === 'ACCEPT') {
      const claimantSnap = await getDoc(doc(this.firestore, `spaces/${spaceId}/participants`, user.uid));
      if (claimantSnap.exists()) {
        const c = claimantSnap.data() as AuctionParticipant;
        if ((c.rtmCardsUsed ?? 0) >= AuctionService.RTM_MAX_CARDS) {
          throw new Error('All 5 RTM cards have already been used by your franchise.');
        }
      }
    }

    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    let abortReason: string | null = null;

    const result = await runRtdTransaction(biddingRef, (currentData) => {
      const rtm = currentData?.rtm as RtmState | undefined;
      if (!rtm || rtm.phase !== 'DECISION_PENDING' || rtm.playerId !== playerId) {
        abortReason = 'The RTM decision window is no longer open.';
        return;
      }
      if (rtm.claimantUid !== user.uid) {
        abortReason = 'Only the RTM claimant can decide.';
        return;
      }
      const nextRtm: RtmState = {
        ...rtm,
        phase: decision === 'ACCEPT' ? 'RESOLVED_MATCHED' : 'RESOLVED_DECLINED',
        declineReason: decision === 'DECLINE' ? 'declined' : null,
      };
      return { ...currentData, rtm: nextRtm };
    });

    if (!result.committed) {
      throw new Error(abortReason || 'Could not submit your RTM decision.');
    }
  }

  /** Host-only: if the counter window lapsed with no submission, the price stays unchanged. */
  async autoFillRtmCounterOnTimeout(spaceId: string, playerId: string): Promise<void> {
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    await runRtdTransaction(biddingRef, (currentData) => {
      const rtm = currentData?.rtm as RtmState | undefined;
      if (!rtm || rtm.phase !== 'COUNTER_PENDING' || rtm.playerId !== playerId) return;
      if (!rtm.counterDeadline || Date.now() < rtm.counterDeadline) return;
      const nextRtm: RtmState = {
        ...rtm,
        counterAmount: rtm.originalBid,
        phase: 'DECISION_PENDING',
        decisionDeadline: Date.now() + AuctionService.RTM_DECISION_WINDOW_MS,
      };
      return { ...currentData, rtm: nextRtm };
    });
  }

  /** Host-only: if the decision window lapsed with no response, treat it as a decline. */
  async autoDeclineRtmOnTimeout(spaceId: string, playerId: string): Promise<void> {
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);
    await runRtdTransaction(biddingRef, (currentData) => {
      const rtm = currentData?.rtm as RtmState | undefined;
      if (!rtm || rtm.phase !== 'DECISION_PENDING' || rtm.playerId !== playerId) return;
      if (!rtm.decisionDeadline || Date.now() < rtm.decisionDeadline) return;
      const nextRtm: RtmState = { ...rtm, phase: 'RESOLVED_DECLINED', declineReason: 'timeout' };
      return { ...currentData, rtm: nextRtm };
    });
  }

  /**
   * Host-only: commits the outcome of a resolved RTM negotiation to
   * Firestore — mirrors `closeAuctionStatus`'s SOLD branch exactly, but
   * sources the buyer/price from `biddingState.rtm` instead of the live bid.
   * Re-verifies the claimant's budget/card limits one more time before
   * honoring a match; if that fails, the sale falls back to the original
   * winner at the (still raised) counter price.
   */
  async finalizeRtmSale(spaceId: string, playerId: string): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const playerRef = doc(this.firestore, `spaces/${spaceId}/players`, playerId);
    const db = getDatabase();
    const biddingRef = rtdRef(db, `spaces/${spaceId}/biddingState`);

    const [spaceSnap, playerSnap, biddingSnap] = await Promise.all([
      getDoc(spaceRef),
      getDoc(playerRef),
      rtdGet(biddingRef)
    ]);
    if (!spaceSnap.exists()) throw new Error('Space does not exist');
    const spaceData = spaceSnap.data();
    if (spaceData['createdBy'] !== user.uid) {
      throw new Error('Only the Space Host can finalize RTM.');
    }

    // IDEMPOTENCY GUARD 1: If player is ALREADY SOLD or UNSOLD in Firestore, do NOT finalize again!
    if (playerSnap.exists()) {
      const pData = playerSnap.data();
      if (pData['status'] === 'SOLD' || pData['status'] === 'UNSOLD') {
        console.warn(`[finalizeRtmSale] Player ${playerId} is already marked as ${pData['status']}. Aborting duplicate finalization.`);
        return;
      }
    }

    const biddingState = biddingSnap.exists() ? biddingSnap.val() : null;
    const rtm = biddingState?.rtm as RtmState | undefined;
    if (!rtm || rtm.playerId !== playerId) return; // already handled elsewhere / stale
    if (rtm.phase !== 'RESOLVED_MATCHED' && rtm.phase !== 'RESOLVED_DECLINED') return;

    // IDEMPOTENCY GUARD 2: If RTM state is already flagged as finalized, return immediately.
    if ((rtm as any).finalized) {
      console.warn(`[finalizeRtmSale] RTM state for player ${playerId} is already finalized.`);
      return;
    }

    const price = rtm.counterAmount ?? rtm.originalBid ?? 0;
    let matched = rtm.phase === 'RESOLVED_MATCHED';
    let declineReason = rtm.declineReason;

    const staticPlayers = await this.loadStaticPlayers();
    const player = staticPlayers.find(p => p.id === playerId);
    const isUncappedIndian = !!player && this.isUncappedIndianPlayer(player);

    // Server-side safety net: re-verify the claimant can actually afford / is
    // still eligible for the match before committing to buying from them.
    if (matched) {
      const claimantSnap = await getDoc(doc(this.firestore, `spaces/${spaceId}/participants`, rtm.claimantUid));
      if (!claimantSnap.exists()) {
        matched = false;
        declineReason = 'rtm-limit-reached';
      } else {
        const c = claimantSnap.data() as AuctionParticipant;
        const cardsOk = (c.rtmCardsUsed ?? 0) < AuctionService.RTM_MAX_CARDS &&
          (!isUncappedIndian || (c.rtmUncappedIndianUsed ?? 0) < AuctionService.RTM_MAX_UNCAPPED_INDIAN);
        const budgetOk = c.budget >= price;
        if (!budgetOk) { matched = false; declineReason = 'insufficient-budget'; }
        else if (!cardsOk) { matched = false; declineReason = 'rtm-limit-reached'; }
      }
      if (!matched) {
        await rtdUpdate(biddingRef, { rtm: { ...rtm, phase: 'RESOLVED_DECLINED', declineReason } });
      }
    }

    const buyerUid = matched ? rtm.claimantUid : rtm.winnerUid;
    if (!buyerUid) {
      await this.closeAuctionStatus(spaceId, playerId, 'UNSOLD');
      return;
    }
    const buyerRef = doc(this.firestore, `spaces/${spaceId}/participants`, buyerUid);
    const currentBids = biddingState?.recentBids || [];
    let updatedBids: any[] = currentBids;

    try {
      await runTransaction(this.firestore, async (transaction) => {
        // IDEMPOTENCY GUARD 3: Re-verify player status inside the transaction loop
        const txPlayerSnap = await transaction.get(playerRef);
        if (txPlayerSnap.exists() && (txPlayerSnap.data()['status'] === 'SOLD' || txPlayerSnap.data()['status'] === 'UNSOLD')) {
          throw new Error('__RTM_ALREADY_FINALIZED__');
        }

        const buyerSnap = await transaction.get(buyerRef);
        if (!buyerSnap.exists()) throw new Error('__RTM_CANNOT_COMPLETE__');
        const buyerData = buyerSnap.data() as AuctionParticipant;
        const newBudget = buyerData.budget - price;
        if (newBudget < 0) throw new Error('__RTM_CANNOT_COMPLETE__');

        const isZeroBidDirectSale = !rtm.winnerUid;
        const participantUpdate: Record<string, any> = { budget: newBudget };
        if (matched && !isZeroBidDirectSale) {
          participantUpdate['rtmCardsUsed'] = (buyerData.rtmCardsUsed ?? 0) + 1;
          if (isUncappedIndian) {
            participantUpdate['rtmUncappedIndianUsed'] = (buyerData.rtmUncappedIndianUsed ?? 0) + 1;
          }
        }
        transaction.update(buyerRef, participantUpdate);

        transaction.update(playerRef, {
          status: 'SOLD',
          soldPrice: price,
          soldTo: buyerUid,
          soldToName: buyerData.displayName,
          soldToTeamId: buyerData.teamId || null,
          soldToTeamName: buyerData.teamName || null,
          isRtmBuy: matched,
          rtmOriginalBidderUid: rtm.winnerUid,
          rtmOriginalBidderName: rtm.winnerName,
          rtmOriginalBidderTeamId: rtm.winnerTeamId,
          rtmOriginalBidAmount: rtm.originalBid,
        });

        const rtmLog = {
          id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
          playerId,
          playerName: biddingState?.currentPlayerName || spaceData['currentPlayerName'] || 'Player',
          bidderId: buyerUid,
          bidderName: buyerData.displayName,
          bidderTeamId: buyerData.teamId || null,
          amount: price,
          timestamp: Date.now(),
          isSold: true,
          isRtm: true,
        };
        updatedBids = [rtmLog, ...currentBids].slice(0, 30);

        transaction.update(spaceRef, {
          currentPlayerId: null,
          currentPlayerName: null,
          currentBid: 0,
          currentBidderId: null,
          currentBidderName: null,
          currentBidderTeamId: null,
          biddingEndTime: null,
          recentBids: updatedBids.map((b: any) => ({ ...b, timestamp: Timestamp.fromMillis(b.timestamp) })),
        });
      });
    } catch (err: any) {
      if (err?.message === '__RTM_ALREADY_FINALIZED__') {
        console.warn(`[finalizeRtmSale] Player ${playerId} was already finalized in a parallel transaction.`);
        return;
      }
      if (err?.message === '__RTM_CANNOT_COMPLETE__') {
        await this.closeAuctionStatus(spaceId, playerId, 'UNSOLD');
        return;
      }
      throw err;
    }

    // Reset the live bid fields only — `rtm` is marked as finalized
    const finalRtm: RtmState = {
      ...rtm,
      phase: matched ? 'RESOLVED_MATCHED' : 'RESOLVED_DECLINED',
      declineReason,
      finalized: true,
    } as any;
    await rtdSet(biddingRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: null,
      recentBids: updatedBids,
      rtm: finalRtm,
    });

    this.logger.logEvent('rtm_resolved', { spaceId, playerId, matched });
  }

  async clearRtmState(spaceId: string): Promise<void> {
    const db = getDatabase();
    await rtdUpdate(rtdRef(db, `spaces/${spaceId}/biddingState`), { rtm: null });
  }

  async resolveRtmDirectSale(spaceId: string, playerId: string, basePrice: number): Promise<boolean> {
    await this.clearRtmState(spaceId);
    return false;
  }

  // ============================================================
  // === ACCELERATE AUCTION MODE ===
  // ============================================================

  /**
   * Host requests accelerate. If a player is currently on the block we mark the
   * space PENDING (the existing close flow finishes that player, then the client
   * calls `enterAccelerateSelection`). If nothing is live, we jump straight to
   * the SELECTING phase and pause the auction.
   */
  async requestAccelerate(spaceId: string): Promise<'PENDING' | 'SELECTING'> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    return runTransaction(this.firestore, async (tx) => {
      const snap = await tx.get(spaceRef);
      if (!snap.exists()) throw new Error('Space does not exist');
      const data = snap.data();
      if (data['createdBy'] !== user.uid) throw new Error('Only the host can accelerate the auction.');
      const hasLivePlayer = !!data['currentPlayerId'];
      const phase = hasLivePlayer ? 'PENDING' : 'SELECTING';
      tx.update(spaceRef, {
        acceleratePhase: phase,
        // Only pause now if no player is live; otherwise wait for the player to finish.
        auctionStatus: hasLivePlayer ? data['auctionStatus'] : 'PAUSED',
      });
      return phase;
    });
  }

  /** Move from PENDING (current player just finished) into the SELECTING phase. */
  async enterAccelerateSelection(spaceId: string): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    await updateDoc(spaceRef, { acceleratePhase: 'SELECTING', auctionStatus: 'PAUSED' });
  }

  /** Host cancels accelerate before finishing — clears picks and resumes the auction. */
  async cancelAccelerate(spaceId: string): Promise<void> {
    const db = getDatabase();
    await rtdRemove(rtdRef(db, `spaces/${spaceId}/acceleratePicks`));
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    await updateDoc(spaceRef, {
      acceleratePhase: null,
      acceleratedPlayerIds: null,
      auctionStatus: 'LIVE',
    });
  }

  /**
   * Participant submits (or re-submits) the players they still want.
   * Stored in RTD under their own UID — safe parallel writes, off Firestore quota.
   */
  async submitAcceleratePicks(spaceId: string, playerIds: string[]): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');
    const db = getDatabase();
    const ref = rtdRef(db, `spaces/${spaceId}/acceleratePicks/${user.uid}`);
    await rtdSet(ref, {
      uid: user.uid,
      displayName: user.displayName || 'Bidder',
      playerIds,
      count: playerIds.length,
    });
  }

  /** Read this user's own saved picks once (used to restore state on rejoin). */
  async getMyAcceleratePicks(spaceId: string, uid: string): Promise<AcceleratePick | null> {
    const db = getDatabase();
    const ref = rtdRef(db, `spaces/${spaceId}/acceleratePicks/${uid}`);
    const snap = await rtdGet(ref);
    return snap.exists() ? (snap.val() as AcceleratePick) : null;
  }

  /** Live stream of everyone's submissions — drives the host's "who submitted" panel. */
  watchAcceleratePicks(spaceId: string): Observable<AcceleratePick[]> {
    const db = getDatabase();
    const picksRef = rtdRef(db, `spaces/${spaceId}/acceleratePicks`);
    return new Observable<AcceleratePick[]>((subscriber) => {
      const unsub = onValue(picksRef, (snap) => {
        const val = snap.exists() ? snap.val() : {};
        subscriber.next(Object.values(val) as AcceleratePick[]);
      }, (err) => subscriber.error(err));
      return () => unsub();
    });
  }

  /**
   * Host finishes selection: union + dedupe everyone's picks into the allowlist,
   * revert any selected-UNSOLD players back to UNBIDDEN, flip the space to ACTIVE,
   * then clear the transient RTD picks. Returns the size of the Accelerated Set.
   */
  async finishAccelerate(spaceId: string): Promise<number> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const db = getDatabase();
    const picksRef = rtdRef(db, `spaces/${spaceId}/acceleratePicks`);
    const picksSnap = await rtdGet(picksRef);
    const picksVal = picksSnap.exists() ? picksSnap.val() : {};

    // 1. Union + dedupe all submitted player ids (host's own picks included).
    const allow = new Set<string>();
    Object.values(picksVal).forEach((p: any) => {
      (p?.playerIds || []).forEach((id: string) => allow.add(id));
    });
    const allowList = [...allow];
    if (allowList.length === 0) {
      throw new Error('No players were selected. Ask managers to submit, or pick some yourself.');
    }

    // 2. Revert any selected players that were UNSOLD back to UNBIDDEN by deleting
    //    their sparse Firestore doc. Upcoming UNBIDDEN players need no write.
    const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
    const unsoldSnap = await getDocs(query(playersRef, where('status', '==', 'UNSOLD')));

    const batch = writeBatch(this.firestore);
    unsoldSnap.docs.forEach((d) => {
      if (allow.has(d.id)) batch.delete(d.ref);
    });

    // 3. Flip the space into ACTIVE accelerate mode with the allowlist (one write).
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    batch.update(spaceRef, {
      acceleratedPlayerIds: allowList,
      acceleratePhase: 'ACTIVE',
      auctionStatus: 'LIVE',
    });

    await batch.commit();

    // 4. Cleanup the transient picks node.
    await rtdRemove(picksRef);

    return allowList.length;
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

  /**
   * Watch live room chat messages from RTDB, sorted by timestamp ascending
   */
  watchChatMessages(spaceId: string): Observable<ChatMessage[]> {
    const db = getDatabase();
    const chatRef = rtdRef(db, `spaces/${spaceId}/chats`);
    return new Observable<ChatMessage[]>((subscriber) => {
      const unsub = onValue(chatRef, (snap) => {
        if (!snap.exists()) {
          subscriber.next([]);
          return;
        }
        const val = snap.val();
        const messages: ChatMessage[] = Object.entries(val).map(([id, data]: [string, any]) => ({
          id,
          ...data,
        }));
        messages.sort((a, b) => {
          const tA = a.timestamp || 0;
          const tB = b.timestamp || 0;
          if (tA !== tB) return tA - tB;
          return (a.id || '').localeCompare(b.id || '');
        });
        subscriber.next(messages);
      }, (err) => subscriber.error(err));
      return () => unsub();
    });
  }

  /**
   * Send a custom chat message into the room's RTDB chats node
   */
  async sendChatMessage(
    spaceId: string,
    messageText: string,
    teamId: string | null,
    photoURL: string | null
  ): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const db = getDatabase();
    const chatRef = rtdRef(db, `spaces/${spaceId}/chats`);
    const newMsgRef = rtdPush(chatRef);

    await rtdSet(newMsgRef, {
      senderId: user.uid,
      senderName: user.displayName || 'Bidder',
      photoURL,
      teamId,
      message: messageText.trim(),
      timestamp: serverTimestamp(),
    });
  }

  /**
   * Toggle a reaction to a specific chat message inside RTDB
   */
  async toggleMessageReaction(spaceId: string, messageId: string, emoji: string): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('Not signed in');

    const db = getDatabase();
    const reactionRef = rtdRef(db, `spaces/${spaceId}/chats/${messageId}/reactions/${emoji}/${user.uid}`);
    
    // Toggle reaction value
    const snap = await rtdGet(reactionRef);
    if (snap.exists() && snap.val() === true) {
      await rtdSet(reactionRef, null);
    } else {
      await rtdSet(reactionRef, true);
    }
  }
}
