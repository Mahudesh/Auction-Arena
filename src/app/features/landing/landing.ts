import { Component, ElementRef, OnInit, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { RevealDirective } from '../../shared/directives/reveal.directive';
import { WordmarkComponent } from '../../shared/components/wordmark';

interface FeatureCard {
  readonly title: string;
  readonly description: string;
  /** SVG path data for the card icon (24x24 viewBox, stroke style). */
  readonly icon: string;
}

@Component({
  selector: 'app-landing',
  imports: [RevealDirective, WordmarkComponent],
  templateUrl: './landing.html',
  host: {
    '(window:scroll)': 'onWindowScroll()'
  }
})
export class Landing implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);
  private readonly elementRef = inject(ElementRef);

  protected readonly timelineProgress = signal(0);
  protected readonly roadmapProgress = signal(0);

  /** Drives the nav/hero CTA: signed-in users get "Go to Dashboard" instead. */
  protected readonly user = this.auth.currentUser;
  protected readonly isSignedIn = computed(() => this.user() !== null);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly particles = Array.from({ length: 30 }, () => ({
    left: Math.random() * 100,
    size: 2 + Math.random() * 3,
    dur: (5 + Math.random() * 5).toFixed(1) + 's',
    delay: (Math.random() * 8).toFixed(1) + 's',
  }));

  /** Shipped in V1 — what the app does today. */
  protected readonly v1Features: readonly FeatureCard[] = [
    {
      title: 'Real-Time Bidding Clock',
      description: 'Dynamic 20-second timer resets instantly on any new bid. Complete microsecond precision.',
      icon: 'M12 6v6h4.5m4.5 0a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
    },
    {
      title: 'Virtual AI Auctioneer',
      description: 'Built-in Text-to-Speech commentary announces player names, team bids, and sold/unsold events.',
      icon: 'M19.114 5.636a9 9 0 0 1 0 12.728M16.463 8.288a5.25 5.25 0 0 1 0 7.424M6.75 8.25l4.72-4.72a.75.75 0 0 1 1.28.53v15.88a.75.75 0 0 1-1.28.53l-4.72-4.72H4.51c-.88 0-1.704-.507-1.938-1.354A9.009 9.009 0 0 1 2.25 12c0-.83.112-1.633.322-2.396C2.806 8.756 3.63 8.25 4.51 8.25H6.75Z',
    },
    {
      title: 'Official Squad & Budget Rules',
      description: 'Enforces 120 Cr budget limits, squad limits (max 25), and overseas quotas (max 8) automatically.',
      icon: 'M2.25 18.75a60.07 60.07 0 0 1 15.797 2.101c.727.198 1.453-.342 1.453-1.096V18.75M3.75 4.5h16.5M10 21.75V12m5 9.75V12',
    },
  ];

  /** Chronological guide steps explaining the game flow. */
  protected readonly howToPlaySteps = [
    {
      title: 'Lobby Setup & Configuration',
      description: 'Host a public or private room. Claim one of the 10 real-time IPL franchises. Configure the purse budget (₹60Cr - ₹120Cr) and custom countdown timers to match your group’s preferences.',
      icon: 'M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.325.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 0 1 1.37.49l1.296 2.247a1.125 1.125 0 0 1-.26 1.43l-1.003.828c-.293.241-.438.613-.43.992a7.723 7.723 0 0 1 0 .252c-.008.379.137.751.43.992l1.004.828c.424.35.534.955.26 1.43l-1.297 2.247a1.125 1.125 0 0 1-1.369.49l-1.217-.456a1.125 1.125 0 0 0-1.075.124c-.073.044-.146.087-.22.128-.332.183-.582.495-.645.869l-.213 1.281c-.09.543-.56.94-1.11.94h-2.594c-.55 0-1.019-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 0 1-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 0 1-1.369-.49l-1.297-2.247a1.125 1.125 0 0 1 .26-1.43l1.004-.828c.292-.241.437-.613.43-.991a6.936 6.936 0 0 1 0-.253c.007-.379-.138-.75-.43-.992l-1.004-.827a1.125 1.125 0 0 1-.26-1.43l1.297-2.247a1.125 1.125 0 0 1 1.37-.49l1.216.456c.356.133.751.072 1.076-.124.072-.041.146-.084.218-.128.333-.183.582-.495.645-.869l.214-1.28Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
      badge: '01 / Setup'
    },
    {
      title: 'Real-Time Gavel Bidding',
      description: 'Players enter the block at base price. Place bids in real-time. Any bid in the final seconds resets the clock (anti-sniping). Increments rise dynamically based on the current bid value.',
      icon: 'M16.862 4.487l1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L6.832 19.82a4.5 4.5 0 0 1-1.897 1.13l-2.685.8.8-2.685a4.5 4.5 0 0 1 1.13-1.897L16.863 4.487zm0 0L19.5 7.125',
      badge: '02 / Auction'
    },
    {
      title: 'Franchise & Wallet Constraints',
      description: 'Franchises are locked into strict squad rules: build a squad of 18-25 players, manage a maximum of 8 overseas players, and stay within your budget limit. Bidding buttons disable if rules are violated.',
      icon: 'M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z',
      badge: '03 / Constraints'
    },
    {
      title: 'Accelerated Shortlist Phase',
      description: 'When at least one manager hits the 18-player minimum, the host can start Accelerated Mode. Bidding pauses while managers select target players from the remaining pool. A shortlist is compiled to finish the draft fast.',
      icon: 'M3.75 13.5l10.5-11.25L12 10.5h8.25L9.75 21.75 12 13.5H3.75z',
      badge: '04 / Acceleration'
    },
    {
      title: 'Marquee Post-Auction AI Report',
      description: 'Instantly generate an AI-commentated post-auction report card. Get a full review of value-for-money steals, predicted starting XIs adjusted for home ground conditions, and franchise grades.',
      icon: 'M9 12h6m-6 4h6m2 5H7a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5.586a1 1 0 0 1 .707.293l5.414 5.414a1 1 0 0 1 .293.707V19a2 2 0 0 1-2 2z',
      badge: '05 / AI Analysis'
    }
  ];

  /** On the roadmap — listed so visitors see where the Arena is heading. */
  protected readonly roadmap: readonly FeatureCard[] = [
    {
      title: 'Custom Player Pool',
      description:
        'Bring your own pool — upload a CSV or JSON list of players with base prices and categories. Run any league, not just IPL.',
      icon: 'M12 16.5V9.75m0 0 3 3m-3-3-3 3M6.75 19.5h10.5a2.25 2.25 0 0 0 2.25-2.25V6.75a2.25 2.25 0 0 0-2.25-2.25H6.75A2.25 2.25 0 0 0 4.5 6.75v10.5a2.25 2.25 0 0 0 2.25 2.25Z',
    },
    {
      title: 'Franchise Chat Lobbies',
      description:
        'In-room chat with animated emoji reactions during live bidding so the trash-talk and strategy happen right where the action is.',
      icon: 'M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.087.16 2.185.283 3.293.369V21l4.076-4.076a1.526 1.526 0 0 1 1.037-.443 48.282 48.282 0 0 0 5.68-.494c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z',
    },
    {
      title: 'RTM Card System',
      description:
        'Right to Match — when a player\'s former franchise goes under the hammer and another team wins the bid, the original franchise can invoke their RTM card to match the price and retain the player.',
      icon: 'M7.5 21 3 16.5m0 0L7.5 12M3 16.5h13.5m0-13.5L21 7.5m0 0L16.5 12M21 7.5H7.5',
    },
  ];

  /** Sample feed shown in the hero demo card (purely illustrative). */
  protected readonly demoFeed = [
    { author: 'Virat Kohli', initial: 'VK', text: 'Bid at 18.50 Cr by RCB', time: 'now' },
    { author: 'MS Dhoni', initial: 'MSD', text: 'Bid at 12.00 Cr by CSK', time: '1m' },
    { author: 'Jasprit Bumrah', initial: 'JB', text: 'Bid at 15.00 Cr by MI', time: '3m' },
    { author: 'Rashid Khan', initial: 'RK', text: 'Bid at 16.00 Cr by GT', time: '5m' },
    { author: 'KL Rahul', initial: 'KL', text: 'Bid at 14.00 Cr by LSG', time: '6m' },
    { author: 'Suryakumar Yadav', initial: 'SKY', text: 'Bid at 13.50 Cr by MI', time: '8m' },
  ];

  /** Doubled so the CSS marquee can loop seamlessly. */
  protected readonly demoFeedLoop = [...this.demoFeed, ...this.demoFeed];

  /** Hero/nav primary action: sign in, or go to the dashboard if already signed in. */
  protected async primaryAction(): Promise<void> {
    if (this.isSignedIn()) {
      await this.router.navigate(['/dashboard']);
      return;
    }

    this.loading.set(true);
    this.error.set(null);
    try {
      await this.auth.loginWithGoogle();
      await this.router.navigate(['/dashboard']);
      this.toast.success(`Welcome, ${this.user()?.displayName ?? 'there'}`);
    } catch (err: unknown) {
      if (this.isPopupClosed(err)) {
        return;
      }
      this.error.set('Could not sign you in. Please try again.');
      console.error('Google sign-in failed', err);
    } finally {
      this.loading.set(false);
    }
  }

  private isPopupClosed(err: unknown): boolean {
    return (
      typeof err === 'object' &&
      err !== null &&
      'code' in err &&
      (err as { code: string }).code === 'auth/popup-closed-by-user'
    );
  }

  ngOnInit(): void {
    setTimeout(() => this.onWindowScroll(), 0);
  }

  protected onWindowScroll() {
    // --- Guide Timeline ---
    const guideContainer = this.elementRef.nativeElement.querySelector('#how-to-play .relative');
    if (guideContainer) {
      const rect = guideContainer.getBoundingClientRect();
      const windowHeight = window.innerHeight;

      const triggerPoint = windowHeight * 0.65;
      const relativeScroll = triggerPoint - rect.top;
      const containerHeight = rect.height;

      let pct = Math.round((relativeScroll / (containerHeight - 120)) * 100);
      if (pct < 0) pct = 0;
      if (pct > 100) pct = 100;

      this.timelineProgress.set(pct);
    }

    // --- Roadmap Timeline ---
    const roadmapContainer = this.elementRef.nativeElement.querySelector('#roadmap .relative');
    if (roadmapContainer) {
      const rect = roadmapContainer.getBoundingClientRect();
      const windowHeight = window.innerHeight;

      const triggerPoint = windowHeight * 0.65;
      const relativeScroll = triggerPoint - rect.top;
      const containerHeight = rect.height;

      let pct = Math.round((relativeScroll / (containerHeight - 120)) * 100);
      if (pct < 0) pct = 0;
      if (pct > 100) pct = 100;

      this.roadmapProgress.set(pct);
    }
  }

  protected isNodeActive(idx: number): boolean {
    const totalSteps = 5;
    const threshold = (idx / (totalSteps - 1)) * 100;
    return this.timelineProgress() >= Math.max(0, threshold - 5);
  }

  protected isRoadmapNodeActive(idx: number): boolean {
    const totalSteps = 3;
    const threshold = (idx / (totalSteps - 1)) * 100;
    return this.roadmapProgress() >= Math.max(0, threshold - 5);
  }
}
