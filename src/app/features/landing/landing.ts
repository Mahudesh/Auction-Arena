import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';

import { AuthService } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { RevealDirective } from '../../shared/directives/reveal.directive';

interface FeatureCard {
  readonly title: string;
  readonly description: string;
  /** SVG path data for the card icon (24x24 viewBox, stroke style). */
  readonly icon: string;
}

@Component({
  selector: 'app-landing',
  imports: [RevealDirective],
  templateUrl: './landing.html',
})
export class Landing {
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly router = inject(Router);

  /** Drives the nav/hero CTA: signed-in users get "Go to Dashboard" instead. */
  protected readonly user = this.auth.currentUser;
  protected readonly isSignedIn = computed(() => this.user() !== null);

  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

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
    {
      title: 'Peer-Resilient Architecture',
      description: 'Powered by Firestore transactions. No server delays, no host dependency conflicts.',
      icon: 'M9 12.75 11.25 15 15 9.75M21 12c0 1.268-.63 2.39-1.593 3.068a3.745 3.745 0 0 1-1.043 3.296 3.745 3.745 0 0 1-3.296 1.043A3.745 3.745 0 0 1 12 21c-1.268 0-2.39-.63-3.068-1.593a3.746 3.746 0 0 1-3.296-1.043 3.745 3.745 0 0 1-1.043-3.296A3.745 3.745 0 0 1 3 12c0-1.268.63-2.39 1.593-3.068a3.745 3.745 0 0 1 1.043-3.296 3.746 3.746 0 0 1 3.296-1.043A3.746 3.746 0 0 1 12 3c1.268 0 2.39.63 3.068 1.593a3.746 3.746 0 0 1 3.296 1.043 3.746 3.746 0 0 1 1.043 3.296A3.745 3.745 0 0 1 21 12Z',
    },
  ];

  /** On the roadmap — listed so visitors see where the Arena is heading. */
  protected readonly roadmap: readonly FeatureCard[] = [
    {
      title: 'Roster Analytics Dashboard',
      description: 'Deep analytical breakdown of franchise spend and player rating index.',
      icon: 'M10.5 6a7.5 7.5 0 1 0 7.5 7.5h-7.5V6Z',
    },
    {
      title: 'Custom Player Pool Seeding',
      description: 'Upload your own custom player lists via CSV/JSON formats.',
      icon: 'M12 16.5V9.75m0 0 3 3m-3-3-3 3M6.75 19.5h10.5a2.25 2.25 0 0 0 2.25-2.25V6.75a2.25 2.25 0 0 0-2.25-2.25H6.75A2.25 2.25 0 0 0 4.5 6.75v10.5a2.25 2.25 0 0 0 2.25 2.25Z',
    },
    {
      title: 'Franchise Chat Lobbies',
      description: 'Live chat rooms with animated emoji reactions during bidding rounds.',
      icon: 'M7.5 8.25h9m-9 3H12m-9.75 1.51c0 1.6 1.123 2.994 2.707 3.227 1.087.16 2.185.283 3.293.369V21l4.076-4.076a1.526 1.526 0 0 1 1.037-.443 48.282 48.282 0 0 0 5.68-.494c1.584-.233 2.707-1.626 2.707-3.228V6.741c0-1.602-1.123-2.995-2.707-3.228A48.394 48.394 0 0 0 12 3c-2.392 0-4.744.175-7.043.513C3.373 3.746 2.25 5.14 2.25 6.741v6.018Z',
    },
    {
      title: 'Automatic Stadium Audio',
      description: 'Simulate full stadium audio effects, sirens, and crowd cheering.',
      icon: 'M9 19.5h6a8 8 0 0 0 8-8V10a8 8 0 0 0-8-8H9a8 8 0 0 0-8 8v1.5a8 8 0 0 0 8 8Z',
    },
  ];

  /** Sample feed shown in the hero demo card (purely illustrative). */
  protected readonly demoFeed = [
    { author: 'Virat Kohli', initial: 'VK', text: 'Bid at 18.50 Cr by RCB', time: 'now' },
    { author: 'MS Dhoni', initial: 'MSD', text: 'Bid at 12.00 Cr by CSK', time: '1m' },
    { author: 'Jasprit Bumrah', initial: 'JB', text: 'Bid at 15.00 Cr by MI', time: '3m' },
    { author: 'Rashid Khan', initial: 'RK', text: 'Bid at 16.00 Cr by GT', time: '5m' },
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
}
