import { Component, computed, effect, input, output, signal } from '@angular/core';

/**
 * Ultra-Premium Unified 3D RTM Floater HUD Widget.
 * Positioned fixed at bottom-right of the viewport for RTM-eligible franchises.
 * Features mobile-friendly compact layout, a top-left close (✕) button
 * overlapping half inside and half outside the card corner, and a floating badge state.
 */
@Component({
  selector: 'app-rtm-floater',
  standalone: true,
  template: `
    <div class="rtm-floater-container" [style.--team-glow]="effectiveTeamGlow()" [style.--team-hex]="effectiveTeamGlow()">
      @if (isClaimed()) {
        <!-- ═══ Premium Claimed Success HUD Card ═══ -->
        <div class="rtm-hud-card rtm-success-card animate-success-entry">
          <div class="hud-accent-bar top-bar"></div>

          <!-- Animated check circle -->
          <div class="success-check-ring">
            <svg class="success-check-svg" viewBox="0 0 52 52">
              <circle class="check-ring-bg" cx="26" cy="26" r="24" />
              <circle class="check-ring-stroke" cx="26" cy="26" r="24" />
              <path class="check-tick" d="M14 27l7.5 7.5L37.5 18" />
            </svg>
          </div>

          <div class="success-hero-text">RTM EXERCISED</div>
          <div class="success-player-name" [title]="playerName()">{{ playerName() }}</div>
          
          <div class="success-status-badge">
            <span class="status-dot"></span> CLAIM CONFIRMED
          </div>

          <div class="hud-accent-bar bottom-bar"></div>
        </div>
      } @else if (isMinimized()) {
        <!-- ═══ Floating Minimized RTM Badge Button ═══ -->
        <button
          type="button"
          (click)="toggleMinimize($event)"
          class="rtm-minimized-badge animate-badge-pop"
          title="Click to expand RTM panel"
        >
          <span class="badge-icon">⚡</span>
          <div class="badge-content">
            <span class="badge-title">RTM ACTION</span>
            <span class="badge-player" [title]="playerName()">{{ playerName() }}</span>
          </div>
          <span class="badge-expand-arrow">⤢</span>
        </button>
      } @else {
        <!-- ═══ Unified Ultra-Premium RTM Floater HUD Card ═══ -->
        <div class="rtm-hud-card animate-hud-entry" (click)="$event.stopPropagation()">
          <!-- Floating Top-Left Close (✕) Button (Half inside, half outside) -->
          <button
            type="button"
            (click)="toggleMinimize($event)"
            class="hud-close-btn"
            title="Minimize RTM Panel"
          >
            ✕
          </button>

          <div class="hud-sweep-wrapper">
            <div class="hud-gold-sweep"></div>
          </div>
          <div class="hud-accent-bar top-bar"></div>

          <!-- Header Bar: Privilege Tag & RTM Counter -->
          <div class="hud-header">
            <div class="hud-privilege-tag">RTM PRIVILEGE</div>
            @if (rtmLeft() !== null) {
              <div class="hud-cards-counter">
                <span class="count-num">{{ rtmLeft() }}</span>
                <span class="count-label">LEFT</span>
              </div>
            }
          </div>

          <!-- Main Emblem & Prompt -->
          <div class="hud-emblem-section">
            <div class="emblem-shield">
              <span class="emblem-text">RTM</span>
            </div>
            <div class="hud-prompt-title">EXERCISE RIGHT TO MATCH?</div>
          </div>

          <!-- Hero Player Spotlight Card -->
          <div class="hud-player-spotlight">
            <div class="player-spotlight-inner">
              <div class="spotlight-tag">TARGET PLAYER</div>
              <div class="player-name-text" [title]="playerName()">{{ playerName() }}</div>
            </div>
          </div>

          <!-- Interactive High-Contrast Action Buttons -->
          <div class="hud-action-row">
            <button
              type="button"
              (click)="confirm()"
              [disabled]="loading()"
              class="hud-btn hud-btn-yes"
            >
              @if (loading()) {
                <span class="btn-spinner"></span>
              } @else {
                <span class="btn-icon">✓</span> YES, CLAIM
              }
            </button>
            <button
              type="button"
              (click)="declineRtm()"
              [disabled]="loading()"
              class="hud-btn hud-btn-no"
            >
              <span class="btn-icon">✕</span> NO, PASS
            </button>
          </div>

          <div class="hud-accent-bar bottom-bar"></div>
        </div>
      }
    </div>
  `,
  styles: [`
    .rtm-floater-container {
      position: relative;
      z-index: 90;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      font-family: 'Barlow Condensed', 'Inter', sans-serif;
    }

    /* ═════════════════════════════════════════════════════════════
       UNIFIED ULTRA-PREMIUM HUD CARD
       ═════════════════════════════════════════════════════════════ */
    .rtm-hud-card {
      width: 260px;
      padding: 16px 18px 14px;
      border-radius: 20px;
      background: linear-gradient(165deg, rgba(15, 23, 42, 0.96) 0%, rgba(10, 15, 30, 0.98) 50%, rgba(6, 10, 20, 0.99) 100%);
      box-shadow:
        0 0 35px color-mix(in srgb, var(--team-glow, #fbbf24) 40%, transparent),
        0 0 70px color-mix(in srgb, var(--team-glow, #fbbf24) 15%, transparent),
        0 20px 50px rgba(0, 0, 0, 0.9);
      backdrop-filter: blur(20px);
      position: relative;
      overflow: visible;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    /* Top-Left Close (✕) Button: Overlapping half inside and half outside top-left */
    .hud-close-btn {
      position: absolute;
      top: -10px;
      left: -10px;
      width: 24px;
      height: 24px;
      border-radius: 50%;
      background: #0f172a;
      border: 2px solid var(--team-glow, #fbbf24);
      color: #ffffff;
      font-size: 11px;
      font-weight: 900;
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.75);
      z-index: 40;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
      line-height: 1;
      padding: 0;
    }
    .hud-close-btn:hover {
      background: #ef4444;
      border-color: #f87171;
      color: #ffffff;
      transform: scale(1.18);
    }

    /* Gold light sweep container (clipped to card bounds) */
    .hud-sweep-wrapper {
      position: absolute;
      inset: 0;
      border-radius: inherit;
      overflow: hidden;
      pointer-events: none;
      z-index: 1;
    }

    .hud-gold-sweep {
      position: absolute;
      inset: 0;
      border-radius: inherit;
      background: linear-gradient(108deg, transparent 30%, rgba(251, 191, 36, 0.12) 48%, rgba(255, 255, 255, 0.15) 50%, rgba(251, 191, 36, 0.12) 52%, transparent 70%);
      transform: translateX(-140%);
      animation: sweep-light 3.5s ease-in-out infinite;
      pointer-events: none;
    }
    @keyframes sweep-light {
      0% { transform: translateX(-140%); }
      100% { transform: translateX(230%); }
    }

    .hud-accent-bar {
      position: absolute;
      left: 0; right: 0;
      height: 3px;
      background: linear-gradient(90deg, transparent 5%, var(--team-glow, #fbbf24) 50%, transparent 95%);
      opacity: 0.85;
    }
    .top-bar { top: 0; }
    .bottom-bar { bottom: 0; }

    /* ── Header Bar ── */
    .hud-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      width: 100%;
      padding-bottom: 2px;
      padding-left: 12px;
    }

    .hud-privilege-tag {
      display: inline-flex;
      align-items: center;
      font-family: 'Inter', system-ui, -apple-system, sans-serif;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: #fef08a;
      text-transform: uppercase;
      filter: drop-shadow(0 0 8px rgba(251, 191, 36, 0.3));
    }

    .hud-cards-counter {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 2px 6px;
    }
    .count-num {
      font-size: 13px;
      font-weight: 900;
      color: #fef08a;
    }
    .count-label {
      font-size: 8px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: rgba(254, 240, 138, 0.7);
      text-transform: uppercase;
    }

    /* ── Main Emblem & Prompt ── */
    .hud-emblem-section {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .emblem-shield {
      width: 38px;
      height: 38px;
      border-radius: 10px;
      background: linear-gradient(135deg, rgba(251, 191, 36, 0.2) 0%, rgba(201, 144, 42, 0.08) 100%);
      display: flex;
      align-items: center;
      justify-content: center;
      box-shadow: 0 0 12px color-mix(in srgb, var(--team-glow, #fbbf24) 30%, transparent);
      flex-shrink: 0;
    }
    .emblem-text {
      font-size: 15px;
      font-weight: 900;
      letter-spacing: 0.08em;
      background: linear-gradient(180deg, #ffffff 0%, #ffd700 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
    }
    .hud-prompt-title {
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 0.08em;
      color: rgba(255, 255, 255, 0.95);
      text-transform: uppercase;
      line-height: 1.2;
    }

    /* ── Hero Player Spotlight ── */
    .hud-player-spotlight {
      width: 100%;
      border-radius: 12px;
      background: linear-gradient(135deg, rgba(30, 41, 59, 0.7) 0%, rgba(15, 23, 42, 0.85) 100%);
      box-shadow: inset 0 0 15px rgba(0, 0, 0, 0.5), 0 0 12px rgba(251, 191, 36, 0.1);
      padding: 10px 12px;
      position: relative;
      overflow: hidden;
    }
    .player-spotlight-inner {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 2px;
    }
    .spotlight-tag {
      font-size: 8px;
      font-weight: 800;
      letter-spacing: 0.15em;
      color: #fbbf24;
      text-transform: uppercase;
      opacity: 0.85;
      text-align: center;
    }
    .player-name-text {
      font-size: 18px;
      font-weight: 900;
      letter-spacing: 0.04em;
      color: #ffffff !important;
      text-transform: uppercase;
      line-height: 1.15;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      text-align: center;
      width: 100%;
      filter: drop-shadow(0 0 10px rgba(255, 215, 0, 0.6));
    }

    /* ── Action Buttons ── */
    .hud-action-row {
      display: flex;
      gap: 8px;
      margin-top: 2px;
    }
    .hud-btn {
      flex: 1;
      height: 38px;
      border-radius: 10px;
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 12px;
      font-weight: 900;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      border: none;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      transition: all 0.2s cubic-bezier(0.16, 1, 0.3, 1);
    }
    .btn-icon {
      font-size: 13px;
    }

    /* YES Button: Golden Gradient Glow */
    .hud-btn-yes {
      background: linear-gradient(135deg, #f59e0b 0%, #fbbf24 50%, #f59e0b 100%) !important;
      color: #090d16 !important;
      font-weight: 900 !important;
      box-shadow: 0 0 20px rgba(251, 191, 36, 0.65), 0 4px 12px rgba(0, 0, 0, 0.4) !important;
    }
    .hud-btn-yes:hover {
      transform: translateY(-2px) scale(1.02);
      box-shadow: 0 0 28px rgba(251, 191, 36, 0.85), 0 6px 16px rgba(0, 0, 0, 0.5) !important;
    }
    .hud-btn-yes:active {
      transform: translateY(0) scale(0.98);
    }
    .hud-btn-yes:disabled {
      opacity: 0.6;
      cursor: not-allowed;
      transform: none !important;
    }

    /* NO Button: Frosted Dark Glass */
    .hud-btn-no {
      background: rgba(30, 41, 59, 0.85) !important;
      color: #f1f5f9 !important;
      border: 1px solid rgba(148, 163, 184, 0.35) !important;
      font-weight: 800 !important;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3) !important;
    }
    .hud-btn-no:hover {
      background: rgba(51, 65, 85, 0.95) !important;
      border-color: rgba(203, 213, 225, 0.6) !important;
      color: #ffffff !important;
      transform: translateY(-1px);
    }
    .hud-btn-no:active {
      transform: translateY(0) scale(0.98);
    }
    .hud-btn-no:disabled {
      opacity: 0.6;
      cursor: not-allowed;
    }

    /* Spinner */
    .btn-spinner {
      width: 14px;
      height: 14px;
      border: 2px solid rgba(9, 13, 22, 0.3);
      border-top-color: #090d16;
      border-radius: 50%;
      animation: spin 0.6s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    /* ═════════════════════════════════════════════════════════════
       FLOATING MINIMIZED BADGE
       ═════════════════════════════════════════════════════════════ */
    .rtm-minimized-badge {
      display: flex;
      align-items: center;
      gap: 10px;
      padding: 8px 16px;
      border-radius: 9999px;
      background: linear-gradient(135deg, rgba(15, 23, 42, 0.96) 0%, rgba(10, 15, 30, 0.98) 100%);
      border: 1.5px solid var(--team-glow, #fbbf24);
      box-shadow:
        0 0 25px color-mix(in srgb, var(--team-glow, #fbbf24) 45%, transparent),
        0 8px 25px rgba(0, 0, 0, 0.7);
      color: #ffffff;
      cursor: pointer;
      transition: all 0.25s cubic-bezier(0.16, 1, 0.3, 1);
      backdrop-filter: blur(16px);
    }
    .rtm-minimized-badge:hover {
      transform: translateY(-2px) scale(1.04);
      box-shadow:
        0 0 35px color-mix(in srgb, var(--team-glow, #fbbf24) 65%, transparent),
        0 12px 30px rgba(0, 0, 0, 0.85);
    }
    .badge-icon {
      font-size: 16px;
      color: #fbbf24;
      filter: drop-shadow(0 0 8px rgba(251, 191, 36, 0.8));
    }
    .badge-content {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      line-height: 1.15;
    }
    .badge-title {
      font-size: 9px;
      font-weight: 800;
      letter-spacing: 0.14em;
      color: #fef08a;
      text-transform: uppercase;
    }
    .badge-player {
      font-size: 12px;
      font-weight: 900;
      color: #ffffff;
      max-width: 120px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .badge-expand-arrow {
      font-size: 13px;
      color: rgba(254, 240, 138, 0.8);
      margin-left: 2px;
    }

    /* ═════════════════════════════════════════════════════════════
       SUCCESS CARD
       ═════════════════════════════════════════════════════════════ */
    .rtm-success-card {
      align-items: center;
      text-align: center;
      padding: 16px 14px;
      gap: 8px;
    }
    .success-check-ring {
      width: 44px;
      height: 44px;
    }
    .success-check-svg { width: 100%; height: 100%; }
    .check-ring-bg { fill: none; stroke: rgba(52, 211, 153, 0.15); stroke-width: 2; }
    .check-ring-stroke {
      fill: none; stroke: #34d399; stroke-width: 2.5;
      stroke-dasharray: 151; stroke-dashoffset: 151; stroke-linecap: round;
      animation: ring-draw 0.6s 0.15s ease-out forwards;
    }
    .check-tick {
      fill: none; stroke: #34d399; stroke-width: 3;
      stroke-linecap: round; stroke-linejoin: round;
      stroke-dasharray: 40; stroke-dashoffset: 40;
      animation: tick-draw 0.4s 0.6s ease-out forwards;
    }
    @keyframes ring-draw { to { stroke-dashoffset: 0; } }
    @keyframes tick-draw { to { stroke-dashoffset: 0; } }

    .success-hero-text {
      font-size: 18px;
      font-weight: 900;
      letter-spacing: 0.12em;
      color: #34d399;
      filter: drop-shadow(0 0 10px rgba(52, 211, 153, 0.5));
    }
    .success-player-name {
      font-size: 16px;
      font-weight: 900;
      color: #ffffff;
      max-width: 200px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .success-status-badge {
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 10px;
      font-weight: 800;
      letter-spacing: 0.1em;
      color: #a7f3d0;
      background: rgba(52, 211, 153, 0.15);
      border: 1px solid rgba(52, 211, 153, 0.3);
      padding: 3px 10px;
      border-radius: 12px;
    }
    .status-dot {
      width: 6px; height: 6px; border-radius: 50%;
      background: #34d399;
      box-shadow: 0 0 8px #34d399;
      animation: dot-pulse 1.5s ease-in-out infinite;
    }
    @keyframes dot-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.4; transform: scale(0.8); }
    }

    /* Animations */
    .animate-hud-entry {
      animation: hud-pop-in 0.45s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    @keyframes hud-pop-in {
      0% { opacity: 0; transform: translateY(16px) scale(0.95); }
      100% { opacity: 1; transform: translateY(0) scale(1); }
    }

    .animate-badge-pop {
      animation: badge-pop-in 0.3s cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    @keyframes badge-pop-in {
      0% { opacity: 0; transform: scale(0.85); }
      100% { opacity: 1; transform: scale(1); }
    }

    .animate-success-entry {
      animation: success-pop 0.55s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
    }
    @keyframes success-pop {
      0% { transform: scale(0.8) translateY(15px); opacity: 0; }
      100% { transform: scale(1) translateY(0); opacity: 1; }
    }

    /* ═════════════════════════════════════════════════════════════
       MOBILE RESPONSIVENESS
       ═════════════════════════════════════════════════════════════ */
    @media (max-width: 640px) {
      .rtm-hud-card {
        width: 220px;
        padding: 10px 12px 10px;
        gap: 8px;
        border-radius: 16px;
      }
      .hud-close-btn {
        top: -9px;
        left: -9px;
        width: 22px;
        height: 22px;
        font-size: 10px;
      }
      .hud-emblem-section {
        gap: 8px;
      }
      .emblem-shield {
        width: 30px;
        height: 30px;
        border-radius: 8px;
      }
      .emblem-text {
        font-size: 13px;
      }
      .hud-prompt-title {
        font-size: 10.5px;
      }
      .hud-player-spotlight {
        padding: 6px 8px;
        border-radius: 10px;
      }
      .player-name-text {
        font-size: 14px;
      }
      .hud-btn {
        height: 32px;
        font-size: 11px;
      }
      .rtm-minimized-badge {
        padding: 6px 12px;
      }
      .badge-player {
        font-size: 11px;
        max-width: 95px;
      }
    }
  `],
})
export class RtmFloaterComponent {
  playerName = input.required<string>();
  loading = input<boolean>(false);
  isClaimed = input<boolean>(false);
  teamHex = input<string>('#fbbf24');
  teamGlow = input<string>('#fbbf24');
  rtmLeft = input<number | null>(null);
  forceOpen = input<boolean>(false);
  exercise = output<void>();
  decline = output<void>();

  protected readonly isMinimized = signal(false);

  constructor() {
    effect(() => {
      // Whenever target player changes, default to expanded card
      if (this.playerName()) {
        this.isMinimized.set(false);
      }
    });
  }

  protected readonly effectiveTeamGlow = computed(() => {
    const g = this.teamGlow() || this.teamHex();
    if (g && typeof g === 'string' && g.trim().startsWith('#') && g.trim().length >= 4) {
      return g.trim();
    }
    return '#fbbf24';
  });

  protected toggleMinimize(event: Event): void {
    event.stopPropagation();
    this.isMinimized.update(val => !val);
  }

  protected confirm(): void {
    this.exercise.emit();
  }

  protected declineRtm(): void {
    this.decline.emit();
  }
}
