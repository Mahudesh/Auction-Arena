import { Injectable, Injector, inject, runInInjectionContext } from '@angular/core';
import {
  CollectionReference,
  Firestore,
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  collectionData,
  deleteDoc,
  doc,
  orderBy,
  query,
  serverTimestamp,
  updateDoc,
} from '@angular/fire/firestore';
import { Observable } from 'rxjs';

import { AuthService } from './auth.service';
import { Announcement } from '../../models/announcement.model';

@Injectable({ providedIn: 'root' })
export class AnnouncementService {
  private readonly firestore = inject(Firestore);
  private readonly auth = inject(AuthService);
  private readonly injector = inject(Injector);

  /** Reference to a space's `announcements` SUBCOLLECTION. */
  private collectionFor(spaceId: string): CollectionReference {
    return collection(this.firestore, 'spaces', spaceId, 'announcements');
  }

  private docFor(spaceId: string, announcementId: string) {
    return doc(this.firestore, 'spaces', spaceId, 'announcements', announcementId);
  }

  /** LIVE stream of a space's announcements, newest first. */
  list(spaceId: string): Observable<Announcement[]> {
    return runInInjectionContext(this.injector, () => {
      const q = query(this.collectionFor(spaceId), orderBy('createdAt', 'desc'));
      return collectionData(q, { idField: 'id' }) as Observable<Announcement[]>;
    });
  }

  /** Posts a new announcement. (Only the owner should call this — enforced in UI now, Rules later.) */
  async post(spaceId: string, text: string): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('You must be signed in to post.');

    await addDoc(this.collectionFor(spaceId), {
      text: text.trim(),
      authorUid: user.uid,
      authorName: user.displayName ?? 'Anonymous',
      pinned: false,
      reactions: {},
      createdAt: serverTimestamp(),
      editedAt: null,
    });
  }

  /** Updates the text of an existing announcement and stamps `editedAt`. */
  async edit(spaceId: string, announcementId: string, text: string): Promise<void> {
    await updateDoc(this.docFor(spaceId, announcementId), {
      text: text.trim(),
      editedAt: serverTimestamp(),
    });
  }

  /** Permanently deletes an announcement. */
  async remove(spaceId: string, announcementId: string): Promise<void> {
    await deleteDoc(this.docFor(spaceId, announcementId));
  }

  /** Toggles the pinned flag. */
  async setPinned(spaceId: string, announcementId: string, pinned: boolean): Promise<void> {
    await updateDoc(this.docFor(spaceId, announcementId), { pinned });
  }

  /**
   * Adds or removes the current user's reaction for a given emoji.
   *
   * Uses a DOTTED FIELD PATH (`reactions.👍`) to update just one key inside the
   * nested map, with `arrayUnion`/`arrayRemove` to toggle the uid — no need to
   * read the whole document first.
   */
  async setReaction(
    spaceId: string,
    announcementId: string,
    emoji: string,
    add: boolean,
  ): Promise<void> {
    const user = this.auth.currentUser();
    if (!user) throw new Error('You must be signed in to react.');

    await updateDoc(this.docFor(spaceId, announcementId), {
      [`reactions.${emoji}`]: add ? arrayUnion(user.uid) : arrayRemove(user.uid),
    });
  }
}
