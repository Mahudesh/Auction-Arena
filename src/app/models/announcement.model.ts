import { Timestamp } from '@angular/fire/firestore';

/**
 * A document in `spaces/{spaceId}/announcements/{id}` — a SUBCOLLECTION nested
 * under its space. Subcollections keep related data scoped to their parent.
 */
export interface Announcement {
  id: string;

  text: string;

  /** uid of the author (the space owner). Identity key for ownership checks. */
  authorUid: string;

  /** Denormalized author name, so we render it without a join to `users`. */
  authorName: string;

  /** Owner can pin important posts to the top. */
  pinned: boolean;

  /**
   * Reactions as a map of emoji → list of uids who reacted with it.
   * Storing uids (not just a count) lets us toggle per-user and prevents
   * double-counting. The count is simply the array length.
   */
  reactions: Record<string, string[]>;

  createdAt: Timestamp | null;

  /** Set when the post is edited; null otherwise. */
  editedAt: Timestamp | null;
}

/** The reaction emojis we offer. */
export const REACTION_EMOJIS = ['👍', '❤️', '🎉', '👀'] as const;
