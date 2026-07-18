import {
  Component,
  ElementRef,
  OnDestroy,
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
import { AuctionService } from '../../core/services/auction.service';
import { ToastService } from '../../core/services/toast.service';
import { LoggerService } from '../../core/services/logger.service';
import { Space, SpaceVisibility } from '../../models/space.model';
import { UserService } from '../../core/services/user.service';
import { AutoAnimateDirective } from '../../shared/directives/auto-animate.directive';
import { RulesBoardComponent } from '../../shared/components/rules-board';
import { WordmarkComponent } from '../../shared/components/wordmark';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-dashboard',
  imports: [FormsModule, AutoAnimateDirective, RulesBoardComponent, WordmarkComponent],
  templateUrl: './dashboard.html',
})
export class Dashboard implements OnDestroy {
  private readonly auth = inject(AuthService);
  private readonly spaces = inject(SpaceService);
  private readonly auction = inject(AuctionService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly userService = inject(UserService);
  private readonly logger = inject(LoggerService);

  protected readonly user = this.auth.currentUser;
  protected readonly showRules = signal(false);
  protected readonly showCoffeeModal = signal(false);
  protected readonly showGuideHint = signal(false);
  protected readonly particles = Array.from({ length: 23 }, () => ({
    left:  Math.random() * 100,
    size:  2 + Math.random() * 3,
    dur:   (5 + Math.random() * 5).toFixed(1) + 's',
    delay: (Math.random() * 8).toFixed(1) + 's',
  }));
  protected readonly profileLoaded = signal(false);
  protected readonly profile = toSignal(
    this.auth.user$.pipe(
      switchMap((u) => u ? this.userService.getProfile(u.uid).pipe(
        tap(() => this.profileLoaded.set(true))
      ) : of(undefined))
    ),
    { initialValue: undefined }
  );

  /**
   * A 1Hz clock signal driving every card's live countdown. One shared timer
   * (not one per card) keeps the dashboard cheap; reads are reactive.
   */
  protected readonly now = signal(Date.now());
  private readonly clock = setInterval(() => this.now.set(Date.now()), 1000);

  ngOnDestroy(): void {
    clearInterval(this.clock);
  }

  /** A room is live when its auction is running (status set by AuctionService). */
  protected isLive(space: Space): boolean {
    return space.auctionStatus === 'LIVE';
  }

  /** Live AND a player is currently on the block (vs. live-but-between-players). */
  protected hasPlayerOnBlock(space: Space): boolean {
    return this.isLive(space) && !!space.currentPlayerName;
  }

  /** Whole seconds left on the current bid window, or null when not counting down. */
  protected secondsLeft(space: Space): number | null {
    const end = space.biddingEndTime;
    if (!end) return null;
    const diff = end.toMillis() - this.now();
    return diff <= 0 ? 0 : Math.ceil(diff / 1000);
  }

  /** mm:ss for the countdown pill. */
  protected formatClock(space: Space): string {
    const s = this.secondsLeft(space) ?? 0;
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  }

  /** Lakhs → "₹X.XX Cr" / "₹X L" for the live bid figure. */
  protected formatBid(lakhs: number | undefined): string {
    const v = lakhs ?? 0;
    return v >= 100 ? `₹${(v / 100).toFixed(2)} Cr` : `₹${v} L`;
  }

  // --- Display name editing ---
  protected readonly editingName = signal(false);
  protected readonly editNameValue = signal('');
  protected readonly savingName = signal(false);

  protected startEditName(): void {
    this.editNameValue.set(this.user()?.displayName || '');
    this.editingName.set(true);
  }

  protected cancelEditName(): void {
    this.editingName.set(false);
  }

  protected async saveDisplayName(): Promise<void> {
    const name = this.editNameValue().trim();
    if (!name) return;
    this.savingName.set(true);
    try {
      await this.auth.updateDisplayName(name);
      this.editingName.set(false);
      this.toast.success('Display name updated');
    } catch {
      this.toast.error('Could not update name. Please try again.');
    } finally {
      this.savingName.set(false);
    }
  }

  /** How many of the user's rooms are live right now — drives the header pulse. */
  protected readonly liveCount = computed(
    () => this.mySpaces().filter((s) => s.auctionStatus === 'LIVE').length,
  );

  // --- Feedback modal & storage ---
  protected readonly showFeedbackModal = signal(false);
  protected readonly feedbackRating = signal(0);
  protected readonly feedbackComments = signal('');
  protected readonly submittingFeedback = signal(false);
  protected readonly hasSubmittedFeedback = signal(false);
  protected readonly feedbackCharCount = computed(() => this.feedbackComments().length);

  protected openFeedbackModal(): void {
    this.feedbackRating.set(0);
    this.feedbackComments.set('');
    this.showFeedbackModal.set(true);
  }

  protected async submitFeedback(): Promise<void> {
    const u = this.user();
    if (!u) return;

    const rating = this.feedbackRating();
    if (rating === 0) {
      this.toast.error('Please select a rating before submitting.');
      return;
    }

    const comments = this.feedbackComments().trim();
    if (comments.length > 500) {
      this.toast.error('Feedback comments cannot exceed 500 characters.');
      return;
    }

    this.submittingFeedback.set(true);
    try {
      await this.userService.submitFeedback(u.uid, {
        rating,
        comments,
        createdAt: new Date(),
        email: u.email,
        displayName: u.displayName,
      });

      this.hasSubmittedFeedback.set(true);
      localStorage.setItem(`feedback_submitted_${u.uid}`, 'true');
      this.showFeedbackModal.set(false);
      this.toast.success('Thank you for your rating & feedback!');
      
      // Reset form state
      this.feedbackRating.set(0);
      this.feedbackComments.set('');
    } catch (err) {
      console.error('Failed to submit feedback:', err);
      this.toast.error('Failed to submit feedback. Please try again.');
    } finally {
      this.submittingFeedback.set(false);
    }
  }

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
  protected readonly newBidTimer = signal(20);
  protected readonly newMaxBudget = signal(120);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  private readonly nameInput = viewChild<ElementRef<HTMLInputElement>>('nameInput');
  private readonly nameEditInput = viewChild<ElementRef<HTMLInputElement>>('nameEditInput');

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
      if (this.profileLoaded()) {
        const p = this.profile();
        this.showGuideHint.set(!p || !p.hasSeenGuide);
      }
    });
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
    effect(() => {
      if (this.editingName()) {
        setTimeout(() => this.nameEditInput()?.nativeElement.focus());
      }
    });
    effect(() => {
      const u = this.user();
      if (u) {
        const cached = localStorage.getItem(`feedback_submitted_${u.uid}`);
        if (cached === 'true') {
          this.hasSubmittedFeedback.set(true);
        } else {
          this.userService.checkFeedbackSubmitted(u.uid).then(submitted => {
            if (submitted) {
              this.hasSubmittedFeedback.set(true);
              localStorage.setItem(`feedback_submitted_${u.uid}`, 'true');
            }
          });
        }
      }
    });
  }

  protected isOwner(space: Space): boolean {
    return space.createdBy === this.user()?.uid;
  }

  /** Open a space's detail/announcements page. */
  protected open(space: Space): void {
    if (space.banned && space.banned.includes(this.user()?.uid ?? '')) {
      this.toast.error('You have been banned from this auction room.');
      return;
    }
    this.router.navigate(['/spaces', space.id]);
  }

  // --- Per-card owner kebab menu + delete ---
  /** Which card's kebab menu is open (only one at a time). */
  protected readonly menuOpenId = signal<string | null>(null);
  /** Space awaiting delete confirmation. */
  protected readonly confirmDeleteSpace = signal<Space | null>(null);
  /** Space id currently being deleted (drives the spinner). */
  protected readonly deletingId = signal<string | null>(null);

  protected toggleMenu(space: Space, event: Event): void {
    event.stopPropagation();
    this.menuOpenId.update((id) => (id === space.id ? null : space.id));
  }

  protected requestDelete(space: Space, event: Event): void {
    event.stopPropagation();
    this.menuOpenId.set(null);
    this.confirmDeleteSpace.set(space);
  }

  protected cancelDelete(): void {
    if (this.deletingId()) return;
    this.confirmDeleteSpace.set(null);
  }

  /**
   * Deletes everything tied to the space: auction docs (players, bids,
   * participants) via the auction service, then announcements + the space
   * document itself. The live list drops the card automatically.
   */
  protected async confirmDelete(): Promise<void> {
    const space = this.confirmDeleteSpace();
    if (!space) return;
    this.deletingId.set(space.id);
    try {
      await this.auction.closeAndDestroyAuction(space.id);
      await this.spaces.deleteSpace(space.id);
      this.toast.success(`“${space.name}” deleted`);
      this.confirmDeleteSpace.set(null);
    } catch (err) {
      this.toast.error('Could not delete the room. Please try again.');
      console.error('Delete room failed', err);
    } finally {
      this.deletingId.set(null);
    }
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
    this.newBidTimer.set(20);
    this.newMaxBudget.set(120);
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
      const budgetLakhs = this.newMaxBudget() * 100; // e.g. 120 Cr -> 12000 Lakhs
      await this.spaces.createSpace(name, this.newVisibility(), this.newBidTimer(), budgetLakhs);
      this.showCreate.set(false);
      this.toast.success(`“${name}” created`);
    } catch (err: any) {
      this.createError.set('Could not create the auction room. Please try again.');
      console.error('Create auction room failed', err);
      this.logger.logEvent('error_space_creation', {
        name,
        error: err?.message || String(err),
        logLevel: 'ERROR'
      });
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
          this.logger.logEvent('error_space_join_code', { code, reason: 'not-found', logLevel: 'ERROR' });
          return;
        case 'already':
          this.toast.info(`You're already in “${result.name}”`);
          this.showJoin.set(false);
          return;
        case 'full':
          this.joinError.set(`“${result.name}” is full. Max 10 members allowed.`);
          this.logger.logEvent('error_space_join_code', { code, reason: 'full', logLevel: 'ERROR' });
          return;
        case 'banned':
          this.joinError.set('You have been banned from this auction room.');
          this.logger.logEvent('error_space_join_code', { code, reason: 'banned', logLevel: 'ERROR' });
          return;
        case 'completed':
          this.joinError.set(`“${result.name}” has already concluded. You cannot join.`);
          this.logger.logEvent('error_space_join_code', { code, reason: 'completed', logLevel: 'ERROR' });
          return;
        case 'joined':
          this.toast.success(`Joined “${result.name}”`);
          this.showJoin.set(false);
          return;
      }
    } catch (err: any) {
      this.joinError.set('Could not join. Please try again.');
      console.error('Join by code failed', err);
      this.logger.logEvent('error_space_join_code', {
        code,
        error: err?.message || String(err),
        logLevel: 'ERROR'
      });
    } finally {
      this.joining.set(false);
    }
  }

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
      this.logger.logEvent('error_space_join_public', {
        spaceId: space.id,
        error: msg,
        logLevel: 'ERROR'
      });
    } finally {
      this.joiningId.set(null);
    }
  }
  protected viewAnalysis(space: Space): void {
    this.router.navigate(['/spaces', space.id, 'post-auction-analysis']);
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    await this.router.navigate(['/']);
    this.toast.info('Signed out');
  }

  protected dismissGuideHint(): void {
    this.showGuideHint.set(false);
    const u = this.user();
    if (u) {
      this.userService.updateProfileFields(u.uid, { hasSeenGuide: true }).catch((err) => {
        console.error('Error updating guide state in Firestore:', err);
      });
    }
  }

  protected openRules(): void {
    this.showRules.set(true);
    this.dismissGuideHint();
  }

  protected readonly copied = signal(false);

  protected copyUpiId(): void {
    navigator.clipboard.writeText('mahudesh23@okhdfcbank');
    this.copied.set(true);
    this.toast.success('UPI ID copied to clipboard!');
    setTimeout(() => this.copied.set(false), 2000);
  }

  protected payViaUpiApp(): void {
    window.location.href = 'upi://pay?pa=mahudesh23@okhdfcbank&pn=Mahudesh%20M&cu=INR';
  }

  protected proceedToCoffee(): void {
    const url = environment.buyMeACoffeeUrl || 'https://buymeacoffee.com/';
    window.open(url, '_blank', 'noopener,noreferrer');
    this.showCoffeeModal.set(false);
  }
}
