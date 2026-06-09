import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
import { Firestore, doc, docData } from '@angular/fire/firestore';
import { Observable, combineLatest, map, of } from 'rxjs';

import { AppUser } from '../../models/user.model';

@Injectable({ providedIn: 'root' })
export class UserService {
  private readonly firestore = inject(Firestore);
  private readonly injector = inject(Injector);

  /** LIVE stream of one user's profile from `users/{uid}` (undefined if missing). */
  getProfile(uid: string): Observable<AppUser | undefined> {
    return runInInjectionContext(this.injector, () => {
      const ref = doc(this.firestore, 'users', uid);
      return docData(ref, { idField: 'uid' }) as Observable<AppUser | undefined>;
    });
  }

  /**
   * LIVE stream of several user profiles, given their uids.
   * `combineLatest` merges the per-user streams into one array that re-emits
   * whenever any profile changes. Missing profiles fall back to a placeholder
   * so a member without a `users` doc still shows up.
   */
  watchProfiles(uids: string[]): Observable<AppUser[]> {
    if (uids.length === 0) {
      return of([]);
    }
    return combineLatest(
      uids.map((uid) =>
        this.getProfile(uid).pipe(
          map(
            (profile): AppUser =>
              profile ?? {
                uid,
                displayName: null,
                email: null,
                photoURL: null,
                createdAt: null,
                lastLoginAt: null,
              },
          ),
        ),
      ),
    );
  }
}
