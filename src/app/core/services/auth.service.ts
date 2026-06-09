import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  Auth,
  GoogleAuthProvider,
  User,
  signInWithPopup,
  signOut,
  user,
} from '@angular/fire/auth';
import { Firestore, doc, getDoc, serverTimestamp, setDoc } from '@angular/fire/firestore';

/**
 * Wraps Firebase Authentication.
 *
 * Every part of the app reads the current user and triggers login/logout
 * THROUGH this service — components never import the Firebase Auth SDK
 * directly. That keeps Firebase details in one place and components thin.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly auth = inject(Auth);
  private readonly firestore = inject(Firestore);

  constructor() {
    this.user$.subscribe(async (u) => {
      if (u) {
        try {
          await this.saveUserProfile(u);
        } catch (e) {
          console.error('Error auto-saving user profile:', e);
        }
      }
    });
  }

  /**
   * Live stream of the signed-in user, or `null` when signed out.
   * Firebase persists the session, so on a page refresh this emits the
   * restored user once auth state has been resolved.
   */
  readonly user$ = user(this.auth);

  /** Signal mirror of `user$`, convenient for reading in components/templates. */
  readonly currentUser = toSignal(this.user$, { initialValue: null });

  /** Opens the Google sign-in popup, then mirrors the profile into Firestore. */
  async loginWithGoogle(): Promise<void> {
    const credential = await signInWithPopup(this.auth, new GoogleAuthProvider());
    await this.saveUserProfile(credential.user);
  }

  /** Signs the current user out. */
  logout(): Promise<void> {
    return signOut(this.auth);
  }

  /**
   * Upserts the user's profile into `users/{uid}`.
   *
   * We read the doc first so `createdAt` is written only ONCE (on first login)
   * and never overwritten, while `lastLoginAt` refreshes every time. `setDoc`
   * with `{ merge: true }` updates the given fields without clobbering the rest.
   */
  private async saveUserProfile(user: User): Promise<void> {
    const ref = doc(this.firestore, 'users', user.uid);
    const profile = {
      uid: user.uid,
      displayName: user.displayName,
      email: user.email,
      photoURL: user.photoURL,
      lastLoginAt: serverTimestamp(),
    };

    const snapshot = await getDoc(ref);
    if (snapshot.exists()) {
      await setDoc(ref, profile, { merge: true });
    } else {
      await setDoc(ref, { ...profile, createdAt: serverTimestamp() });
    }
  }
}
