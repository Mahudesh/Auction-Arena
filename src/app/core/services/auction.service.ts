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
  orderBy,
  limit,
  serverTimestamp,
  Timestamp,
  deleteDoc,
  where,
  getDocs,
  getDoc
} from '@angular/fire/firestore';
import { Observable } from 'rxjs';
import { AuthService } from './auth.service';
import { AuctionPlayer, AuctionParticipant, BidLog } from '../../models/auction.model';

@Injectable({ providedIn: 'root' })
export class AuctionService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(AuthService);

  /** Seeding the players from JSON to subcollection in chunks of 450 to avoid Firestore limits */
  async seedAuctionPlayers(
    spaceId: string, 
    players: Omit<AuctionPlayer, 'soldTo' | 'soldToName'>[],
    onProgress?: (currentBatch: number, totalBatches: number) => void
  ): Promise<void> {
    const chunkSize = 200;
    const totalBatches = Math.ceil(players.length / chunkSize);
    
    for (let i = 0; i < players.length; i += chunkSize) {
      const chunk = players.slice(i, i + chunkSize);
      const batch = writeBatch(this.firestore);
      
      chunk.forEach(p => {
        const pRef = doc(this.firestore, `spaces/${spaceId}/players`, p.id);
        batch.set(pRef, {
          id: p.id,
          name: p.name,
          role: p.role,
          nationality: p.nationality,
          basePrice: p.basePrice,
          photoUrl: p.photoUrl,
          status: 'UNBIDDEN',
          soldPrice: 0,
          soldTo: null,
          soldToName: null,
          set: p.set || null,
          setName: p.setName || null,
          cappedStatus: p.cappedStatus || null
        });
      });
      
      await batch.commit();

      if (onProgress) {
        onProgress(Math.floor(i / chunkSize) + 1, totalBatches);
      }
    }

    // Reset space auction fields
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const spaceBatch = writeBatch(this.firestore);
    spaceBatch.update(spaceRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      biddingEndTime: null,
      auctionStatus: 'LIVE'
    });
    await spaceBatch.commit();
  }

  /** Reset all collections and reset budgets */
  async resetAuction(spaceId: string): Promise<void> {
    const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
    const playersSnapshot = await getDocs(query(playersRef));
    
    const bidsRef = collection(this.firestore, `spaces/${spaceId}/bids`);
    const bidsSnapshot = await getDocs(query(bidsRef));

    const participantsRef = collection(this.firestore, `spaces/${spaceId}/participants`);
    const participantsSnapshot = await getDocs(query(participantsRef));

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const spaceSnap = await getDoc(spaceRef);
    const spaceData = spaceSnap.exists() ? spaceSnap.data() : null;
    const maxBudget = spaceData?.['maxBudget'] || 12000;

    const batch = writeBatch(this.firestore);

    // Delete players
    playersSnapshot.docs.forEach(d => batch.delete(d.ref));
    
    // Delete bids
    bidsSnapshot.docs.forEach(d => batch.delete(d.ref));

    // Reset budgets for participants
    participantsSnapshot.docs.forEach(d => {
      batch.update(d.ref, { budget: maxBudget }); // Reset to dynamic maxBudget
    });

    // Reset space state
    batch.update(spaceRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      biddingEndTime: null,
      auctionStatus: 'WAITING'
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

  /** Select IPL Franchise team for participant */
  async selectTeam(spaceId: string, uid: string, teamId: string, teamName: string): Promise<void> {
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, uid);
    await runTransaction(this.firestore, async (transaction) => {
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

  /** Watch all players subcollection */
  watchPlayers(spaceId: string): Observable<AuctionPlayer[]> {
    const ref = collection(this.firestore, `spaces/${spaceId}/players`);
    return collectionData(ref, { idField: 'id' }) as Observable<AuctionPlayer[]>;
  }

  /** Watch all participants subcollection */
  watchParticipants(spaceId: string): Observable<AuctionParticipant[]> {
    const ref = collection(this.firestore, `spaces/${spaceId}/participants`);
    return collectionData(ref, { idField: 'uid' }) as Observable<AuctionParticipant[]>;
  }

  /** Watch bid logs ordered by time (limit to 30) */
  watchBids(spaceId: string): Observable<BidLog[]> {
    const ref = collection(this.firestore, `spaces/${spaceId}/bids`);
    const q = query(ref, orderBy('timestamp', 'desc'), limit(50));
    return collectionData(q, { idField: 'id' }) as Observable<BidLog[]>;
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
      const timerSec = spaceData['bidTimer'] || 20;
      const now = Date.now();
      const newEndTime = Timestamp.fromMillis(now + (timerSec * 1000));

      // 6. Update Space Document
      transaction.update(spaceRef, {
        currentBid: newBid,
        currentBidderId: user.uid,
        currentBidderName: participantData.teamId ? `${user.displayName} (${participantData.teamId})` : (user.displayName || 'Bidder'),
        currentBidderTeamId: participantData.teamId || null,
        biddingEndTime: newEndTime
      });

      // 7. Write Bid Log document
      const bidLogRef = doc(collection(this.firestore, `spaces/${spaceId}/bids`));
      transaction.set(bidLogRef, {
        id: bidLogRef.id,
        playerId: playerId,
        playerName: spaceData['currentPlayerName'] || 'Player',
        bidderId: user.uid,
        bidderName: user.displayName || 'Bidder',
        bidderTeamId: participantData.teamId || null,
        amount: newBid,
        timestamp: serverTimestamp()
      });
    });

    // Clean up oldest bids asynchronously
    this.cleanupOldBids(spaceId, 50);
  }

  /** Put player on block, update space and start timer */
  async startPlayerAuction(spaceId: string, player: AuctionPlayer, durationSeconds?: number): Promise<void> {
    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    const playerRef = doc(this.firestore, `spaces/${spaceId}/players`, player.id);
    const spaceSnap = await getDoc(spaceRef);
    const spaceData = spaceSnap.exists() ? spaceSnap.data() : null;
    const timerSec = durationSeconds ?? spaceData?.['bidTimer'] ?? 20;

    const batch = writeBatch(this.firestore);

    // Set player to IN_PROGRESS
    batch.update(playerRef, { status: 'IN_PROGRESS' });

    // Set space active fields
    batch.update(spaceRef, {
      currentPlayerId: player.id,
      currentPlayerName: player.name,
      currentBid: player.basePrice,
      currentBidderId: null,
      currentBidderName: null,
      currentBidderTeamId: null,
      biddingEndTime: Timestamp.fromMillis(Date.now() + timerSec * 1000),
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
        transaction.update(spaceRef, {
          currentPlayerId: null,
          currentPlayerName: null,
          currentBid: 0,
          currentBidderId: null,
          currentBidderName: null,
          currentBidderTeamId: null,
          biddingEndTime: null
        });

        // Write Unsold Bid Log
        const bidLogRef = doc(collection(this.firestore, `spaces/${spaceId}/bids`));
        transaction.set(bidLogRef, {
          id: bidLogRef.id,
          playerId: playerId,
          playerName: spaceData['currentPlayerName'] || 'Player',
          bidderId: 'system_unsold',
          bidderName: 'UNSOLD',
          bidderTeamId: null,
          amount: 0,
          timestamp: serverTimestamp(),
          isUnsold: true
        });
      });

      this.cleanupOldBids(spaceId, 50);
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

      // Clear space fields
      transaction.update(spaceRef, {
        currentPlayerId: null,
        currentPlayerName: null,
        currentBid: 0,
        currentBidderId: null,
        currentBidderName: null,
        currentBidderTeamId: null,
        biddingEndTime: null
      });

      // Write Sold Bid Log
      const bidLogRef = doc(collection(this.firestore, `spaces/${spaceId}/bids`));
      transaction.set(bidLogRef, {
        id: bidLogRef.id,
        playerId: playerId,
        playerName: spaceData['currentPlayerName'] || 'Player',
        bidderId: bidderId,
        bidderName: participantData.displayName,
        bidderTeamId: participantData.teamId || null,
        amount: finalPrice,
        timestamp: serverTimestamp(),
        isSold: true
      });
    });

    this.cleanupOldBids(spaceId, 50);
  }

  /** Cleanup old bids beyond a maxLimit to optimize storage */
  private async cleanupOldBids(spaceId: string, maxLimit: number): Promise<void> {
    try {
      const bidsRef = collection(this.firestore, `spaces/${spaceId}/bids`);
      const q = query(bidsRef, orderBy('timestamp', 'desc'));
      const snap = await getDocs(q);
      if (snap.size > maxLimit) {
        const batch = writeBatch(this.firestore);
        const docsToDelete = snap.docs.slice(maxLimit);
        for (const docSnap of docsToDelete) {
          batch.delete(docSnap.ref);
        }
        await batch.commit();
        console.log(`Cleaned up ${docsToDelete.length} old bids from database.`);
      }
    } catch (err) {
      console.warn('Error cleaning up old bids:', err);
    }
  }

  /** Remove a single participant when they leave the page */
  async leaveAuction(spaceId: string, uid: string): Promise<void> {
    const pRef = doc(this.firestore, `spaces/${spaceId}/participants`, uid);
    try {
      await deleteDoc(pRef);

      // Release all players bought by this participant back to the pool
      const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
      const q = query(playersRef, where('soldTo', '==', uid));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const batch = writeBatch(this.firestore);
        snap.docs.forEach(d => {
          batch.update(d.ref, {
            status: 'UNBIDDEN',
            soldPrice: null,
            soldTo: null,
            soldToName: null,
            soldToTeamId: null,
            soldToTeamName: null
          });
        });
        await batch.commit();
      }
    } catch (e) {
      console.warn('Error deleting participant doc on leave:', e);
    }
  }

  /**
   * Host leaves the auction: stop bidding and tear down players/bids, but KEEP
   * the other participants' docs intact. Their clients detect the owner's
   * absence (owner participant removed) and show the "Host has left" modal,
   * then self-remove as they redirect. Resets space state to WAITING.
   */
  async hostLeaveAuction(spaceId: string, ownerUid: string): Promise<void> {
    const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
    const playersSnapshot = await getDocs(query(playersRef));

    const bidsRef = collection(this.firestore, `spaces/${spaceId}/bids`);
    const bidsSnapshot = await getDocs(query(bidsRef));

    const batch = writeBatch(this.firestore);

    playersSnapshot.docs.forEach((d) => batch.delete(d.ref));
    bidsSnapshot.docs.forEach((d) => batch.delete(d.ref));

    // Remove ONLY the owner's participant — this is the signal others detect.
    batch.delete(doc(this.firestore, `spaces/${spaceId}/participants`, ownerUid));

    const spaceRef = doc(this.firestore, 'spaces', spaceId);
    batch.update(spaceRef, {
      currentPlayerId: null,
      currentPlayerName: null,
      currentBid: 0,
      currentBidderId: null,
      currentBidderName: null,
      biddingEndTime: null,
      auctionStatus: 'WAITING',
    });

    await batch.commit();
  }

  /** Destroys all auction documents and resets space state when Host leaves */
  async closeAndDestroyAuction(spaceId: string): Promise<void> {
    const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
    const playersSnapshot = await getDocs(query(playersRef));
    
    const bidsRef = collection(this.firestore, `spaces/${spaceId}/bids`);
    const bidsSnapshot = await getDocs(query(bidsRef));

    const participantsRef = collection(this.firestore, `spaces/${spaceId}/participants`);
    const participantsSnapshot = await getDocs(query(participantsRef));

    const batch = writeBatch(this.firestore);

    // Delete players
    playersSnapshot.docs.forEach(d => batch.delete(d.ref));
    
    // Delete bids
    bidsSnapshot.docs.forEach(d => batch.delete(d.ref));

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
      auctionStatus: 'WAITING'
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
        biddingEndTime: null
      });
    });
  }
}

