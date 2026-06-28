import { Timestamp } from '@angular/fire/firestore';

/**
 * Shape of a document in the `users` collection (doc id = the user's uid).
 *
 * We mirror the Firebase Auth profile into Firestore so other features can read
 * member details (names, avatars) without relying on the Auth record, which is
 * only available for the currently signed-in user.
 */
export interface AppUser {
  uid: string;
  displayName: string | null;
  email: string | null;
  photoURL: string | null;

  /** Set once, when the user doc is first created. */
  createdAt: Timestamp | null;

  /** Refreshed on every sign-in. */
  lastLoginAt: Timestamp | null;

  /** Tracks if the user has dismissed or read the onboarding rules guide. */
  hasSeenGuide?: boolean;
}
