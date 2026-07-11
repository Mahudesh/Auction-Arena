import { Injectable, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import {
  Auth,
  GoogleAuthProvider,
  User,
  signInWithPopup,
  signOut,
  updateProfile,
  user,
} from '@angular/fire/auth';
import { Firestore, serverTimestamp } from '@angular/fire/firestore';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { Subject, merge } from 'rxjs';
import { LoggerService } from './logger.service';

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
  private readonly logger = inject(LoggerService);

  // Emits the current Firebase Auth user whenever we need to force the signal
  // to refresh (e.g. after updateProfile, which doesn't trigger onAuthStateChanged).
  private readonly refresh$ = new Subject<User | null>();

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
   * Merges Firebase Auth state changes with manual refresh triggers so the
   * signal stays in sync after profile edits (updateProfile doesn't fire
   * onAuthStateChanged by itself).
   */
  readonly user$ = merge(user(this.auth), this.refresh$);

  /** Signal mirror of `user$`, convenient for reading in components/templates. */
  readonly currentUser = toSignal(this.user$, { initialValue: null });

  /** Opens the Google sign-in popup, then mirrors the profile into Firestore. */
  async loginWithGoogle(): Promise<void> {
    const credential = await signInWithPopup(this.auth, new GoogleAuthProvider());
    await this.saveUserProfile(credential.user);
    this.logger.logEvent('user_login', {
      email: credential.user.email,
      provider: 'google',
    });
  }

  /** Signs the current user out. */
  async logout(): Promise<void> {
    const user = this.auth.currentUser;
    if (user) {
      this.logger.logEvent('user_logout', { email: user.email });
    }
    await signOut(this.auth);
  }

  /**
   * Returns a fresh Firebase ID token for the signed-in use
   */
  getIdToken(): Promise<string> {
    const u = this.auth.currentUser;
    if (!u) throw new Error('Not signed in');
    return u.getIdToken();
  }

  /**
   * Updates the user's display name in both Firebase Auth and Firestore.
   * Marks the Firestore doc with `hasCustomName: true` so subsequent logins
   * don't overwrite it with the original Google name.
   * Pushes the updated user into refresh$ so every component signal reflects
   * the new name immediately without a page reload.
   */
  async updateDisplayName(newName: string): Promise<void> {
    const u = this.auth.currentUser;
    if (!u) throw new Error('Not signed in');
    const oldName = u.displayName;
    // Update Firebase Auth so all existing u.displayName reads pick up the new name
    await updateProfile(u, { displayName: newName });
    // Persist in Firestore and flag as user-customised
    const ref = doc(this.firestore, 'users', u.uid);
    await setDoc(ref, { displayName: newName, hasCustomName: true }, { merge: true });
    // Force the currentUser signal to re-emit with the updated profile
    this.refresh$.next(this.auth.currentUser);
    this.logger.logEvent('user_display_name_updated', {
      oldName,
      newName,
    });
  }

  /**
   * Upserts the user's profile into `users/{uid}`.
   *
   * We read the doc first so `createdAt` is written only ONCE (on first login)
   * and never overwritten, while `lastLoginAt` refreshes every time. If the
   * user has previously set a custom name (`hasCustomName: true`), we skip
   * writing `displayName` so the Google login doesn't overwrite their choice.
   */
  private async saveUserProfile(user: User, attempt = 1): Promise<void> {
    try {
      const ref = doc(this.firestore, 'users', user.uid);
      const snapshot = await getDoc(ref);

      if (snapshot.exists()) {
        const base: Record<string, unknown> = {
          uid: user.uid,
          email: user.email,
          photoURL: user.photoURL,
          lastLoginAt: serverTimestamp(),
        };
        // Preserve the user's custom name — don't overwrite with the Google name
        if (!snapshot.data()['hasCustomName']) {
          base['displayName'] = user.displayName;
        }
        await setDoc(ref, base, { merge: true });
      } else {
        await setDoc(ref, {
          uid: user.uid,
          displayName: user.displayName,
          email: user.email,
          photoURL: user.photoURL,
          lastLoginAt: serverTimestamp(),
          createdAt: serverTimestamp(),
        });
      }
    } catch (err: any) {
      // If it's a permission error, we might be hitting a race condition where Firestore
      // has not registered the authentication token yet. Retry after a short delay.
      const isPermissionError =
        err &&
        (err.code === 'permission-denied' ||
          (err.message && err.message.toLowerCase().includes('permission')));

      if (isPermissionError && attempt < 3) {
        console.warn(
          `saveUserProfile: Permission denied. Retrying in 250ms (attempt ${attempt}/3)...`
        );
        await new Promise((resolve) => setTimeout(resolve, 250));
        return this.saveUserProfile(user, attempt + 1);
      }
      throw err;
    }
  }
}
