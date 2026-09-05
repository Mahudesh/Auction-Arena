import { Timestamp } from '@angular/fire/firestore';
import { BidLog, RtmState } from './auction.model';

/** Public spaces show up in Discover; private spaces are join-by-code only. */
export type SpaceVisibility = 'public' | 'private';

/** Outcome of attempting to join a space by its code. */
export interface JoinResult {
  status: 'joined' | 'already' | 'not-found' | 'full' | 'banned' | 'completed';
  spaceId?: string;
  name?: string;
}

/**
 * Shape of a document in the `spaces` collection.
 *
 * Firestore is schemaless — this interface is how WE keep documents consistent
 * in TypeScript. `uid` is the identity key; name/email are denormalized copies
 * kept only for display.
 */
export interface Space {
  /** Firestore document id (set by us when reading, not stored in the doc). */
  id: string;

  name: string;

  /** 'public' → listed in Discover for everyone; 'private' → code-only, hidden. */
  visibility: SpaceVisibility;

  /** uid of the creator — the identity key, and (later) the only one who can post. */
  createdBy: string;

  /** Denormalized creator name, for showing "Created by X" without a second read. */
  createdByName: string;

  /** Denormalized creator email — a display/contact copy (uid stays the key). */
  createdByEmail: string;

  /** Short code others type to join (works for both public and private spaces). */
  joinCode: string;

  /** uids of everyone in the space. Array → easy membership checks + queries. */
  members: string[];

  /** Server-assigned creation time. Briefly null on the creating device. */
  createdAt: Timestamp | null;

  // --- Auction Extensions ---
  currentPlayerId?: string | null;
  currentPlayerName?: string | null;
  currentBid?: number;
  currentBidderId?: string | null;
  currentBidderName?: string | null;
  currentBidderTeamId?: string | null;
  biddingEndTime?: Timestamp | null;
  auctionStatus?: 'WAITING' | 'LIVE' | 'PAUSED' | 'CONCLUDED';
  bidTimer?: number;
  currentBidTimer?: number;
  maxBudget?: number;
  banned?: string[];

  // --- Accelerate Auction Mode ---
  /**
   * Drives the accelerate flow. `undefined`/null = normal auction.
   * PENDING   — host requested accelerate while a player was on the block; we
   *             finish the current player first.
   * SELECTING — auction paused; everyone ticks players + submits.
   * ACTIVE    — the deduplicated Accelerated Set is running (picker constrained
   *             to `acceleratedPlayerIds`).
   */
  acceleratePhase?: 'PENDING' | 'SELECTING' | 'ACTIVE' | null;
  /** The deduplicated allowlist of player ids that make up the Accelerated Set. */
  acceleratedPlayerIds?: string[] | null;

  /** Last 30 bid log entries stored inline to avoid a separate subcollection. */
  recentBids?: BidLog[];

  /** Right to Match negotiation state for the player currently on the block, if any. */
  rtm?: RtmState | null;
}

