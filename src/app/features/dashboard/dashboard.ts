import {
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { of, switchMap, tap } from 'rxjs';

import { AuthService } from '../../core/services/auth.service';
import { SpaceService } from '../../core/services/space.service';
import { ToastService } from '../../core/services/toast.service';
import { Space, SpaceVisibility } from '../../models/space.model';
import { AutoAnimateDirective } from '../../shared/directives/auto-animate.directive';

@Component({
  selector: 'app-dashboard',
  imports: [FormsModule, AutoAnimateDirective],
  templateUrl: './dashboard.html',
})
export class Dashboard {
  private readonly auth = inject(AuthService);
  private readonly spaces = inject(SpaceService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  protected readonly user = this.auth.currentUser;

  // Track first emission so we can show skeletons instead of an empty flash.
  protected readonly mySpacesLoaded = signal(false);
  protected readonly publicLoaded = signal(false);

  /**
   * Spaces the user belongs to. Piping the auth stream into the query lets the
   * list re-subscribe with the right uid once the user resolves.
   */
  protected readonly mySpaces = toSignal(
    this.auth.user$.pipe(
      switchMap((u) => (u ? this.spaces.mySpaces(u.uid) : of([] as Space[]))),
      tap(() => this.mySpacesLoaded.set(true)),
    ),
    { initialValue: [] as Space[] },
  );

  private readonly allPublic = toSignal(
    this.spaces.publicSpaces().pipe(tap(() => this.publicLoaded.set(true))),
    { initialValue: [] as Space[] },
  );

  /** Public spaces the user hasn't joined yet — what shows up in Discover. */
  protected readonly discover = computed(() => {
    const uid = this.user()?.uid;
    return this.allPublic().filter((s) => !uid || !s.members.includes(uid));
  });

  /** Which card's code was just copied (drives the brief check-mark). */
  protected readonly copiedId = signal<string | null>(null);

  // --- Create modal ---
  protected readonly showCreate = signal(false);
  protected readonly newName = signal('');
  protected readonly newVisibility = signal<SpaceVisibility>('public');
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');

  // --- Join-by-code modal ---
  protected readonly showJoin = signal(false);
  protected readonly joinInput = signal('');
  protected readonly joining = signal(false);
  protected readonly joinError = signal<string | null>(null);
  private readonly codeInput = viewChild<ElementRef<HTMLInputElement>>('codeInput');

  /** Tracks which Discover card is mid-join, to disable just that button. */
  protected readonly joiningId = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (this.showCreate()) {
        setTimeout(() => this.nameInput()?.nativeElement.focus());
      }
    });
    effect(() => {
      if (this.showJoin()) {
        setTimeout(() => this.codeInput()?.nativeElement.focus());
      }
    });
  }

  protected isOwner(space: Space): boolean {
    return space.createdBy === this.user()?.uid;
  }

  /** Open a space's detail/announcements page. */
  protected open(space: Space): void {
    this.router.navigate(['/spaces', space.id]);
  }

  /** Copy a space's join code to the clipboard with brief visual + toast feedback. */
  protected async copyCode(space: Space, event: Event): Promise<void> {
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(space.joinCode);
      this.copiedId.set(space.id);
      this.toast.success('Code copied to clipboard');
      setTimeout(() => {
        if (this.copiedId() === space.id) this.copiedId.set(null);
      }, 1500);
    } catch {
      this.toast.error('Could not copy the code');
    }
  }

  // --- Create flow ---
  protected openCreate(): void {
    this.newName.set('');
    this.newVisibility.set('public');
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected closeCreate(): void {
    if (this.creating()) return;
    this.showCreate.set(false);
  }

  protected async submitCreate(): Promise<void> {
    const name = this.newName().trim();
    if (!name) {
      this.createError.set('Please enter a name.');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      await this.spaces.createSpace(name, this.newVisibility());
      this.showCreate.set(false);
      this.toast.success(`“${name}” created`);
    } catch (err) {
      this.createError.set('Could not create the auction room. Please try again.');
      console.error('Create auction room failed', err);
    } finally {
      this.creating.set(false);
    }
  }

  // --- Join flow ---
  protected openJoin(): void {
    this.joinInput.set('');
    this.joinError.set(null);
    this.showJoin.set(true);
  }

  protected closeJoin(): void {
    if (this.joining()) return;
    this.showJoin.set(false);
  }

  protected async submitJoin(): Promise<void> {
    const code = this.joinInput().trim();
    if (code.length < 4) {
      this.joinError.set('Enter the room code.');
      return;
    }
    this.joining.set(true);
    this.joinError.set(null);
    try {
      const result = await this.spaces.joinByCode(code);
      switch (result.status) {
        case 'not-found':
          this.joinError.set('No auction room found with that code.');
          return;
        case 'already':
          this.toast.info(`You're already in “${result.name}”`);
          this.showJoin.set(false);
          return;
        case 'full':
          this.joinError.set(`“${result.name}” is full. Max 5 members allowed.`);
          return;
        case 'joined':
          this.toast.success(`Joined “${result.name}”`);
          this.showJoin.set(false);
          return;
      }
    } catch (err) {
      this.joinError.set('Could not join. Please try again.');
      console.error('Join by code failed', err);
    } finally {
      this.joining.set(false);
    }
  }

  /** Join a public space straight from the Discover list. */
  protected async joinPublic(space: Space): Promise<void> {
    this.joiningId.set(space.id);
    try {
      await this.spaces.joinSpace(space.id);
      this.toast.success(`Joined “${space.name}”`);
      // It moves into "My Spaces" automatically via the real-time stream.
    } catch (err: any) {
      const msg = err?.message || 'Could not join. Please try again.';
      this.toast.error(msg);
      console.error('Join public room failed', err);
    } finally {
      this.joiningId.set(null);
    }
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigate(['/']);
    this.toast.info('Signed out');
  }
}
