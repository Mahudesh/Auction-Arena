import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
import {
  Firestore,
  doc,
  docData,
  collection,
  collectionData,
  query,
  where,
  documentId,
  setDoc,
  addDoc,
  getDocs,
  limit,
} from '@angular/fire/firestore';
import { Observable, map, of } from 'rxjs';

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
   * Uses a single query with the 'in' operator to retrieve up to 30 profiles,
   * keeping listener count at exactly 1.
   * Missing profiles fall back to a placeholder so a member without a `users` doc still shows up.
   */
  watchProfiles(uids: string[]): Observable<AppUser[]> {
    if (uids.length === 0) {
      return of([]);
    }
    return runInInjectionContext(this.injector, () => {
      const activeUids = uids.slice(0, 30);
      const ref = collection(this.firestore, 'users');
      const q = query(ref, where(documentId(), 'in', activeUids));
      return (collectionData(q, { idField: 'uid' }) as Observable<AppUser[]>).pipe(
        map((profiles) => {
          const profileMap = new Map(profiles.map((p) => [p.uid, p]));
          return uids.map(
            (uid): AppUser =>
              profileMap.get(uid) ?? {
                uid,
                displayName: null,
                email: null,
                photoURL: null,
                createdAt: null,
                lastLoginAt: null,
              },
          );
        }),
      );
    });
  }

  /** Updates fields within a user's Firestore document. */
  async updateProfileFields(uid: string, fields: Partial<AppUser>): Promise<void> {
    const ref = doc(this.firestore, 'users', uid);
    await setDoc(ref, fields, { merge: true });
  }

  /** Submits user feedback under users/{uid}/feedback subcollection. */
  async submitFeedback(
    uid: string,
    feedback: {
      rating: number;
      comments: string;
      createdAt: any;
      email: string | null;
      displayName: string | null;
    }
  ): Promise<void> {
    const ref = collection(this.firestore, `users/${uid}/feedback`);
    await addDoc(ref, feedback);
  }

  /** Checks if a user has already submitted feedback. */
  async checkFeedbackSubmitted(uid: string): Promise<boolean> {
    const ref = collection(this.firestore, `users/${uid}/feedback`);
    const q = query(ref, limit(1));
    const snap = await getDocs(q);
    return !snap.empty;
  }
}
