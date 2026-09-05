import { Component, HostListener, computed, input, output, signal } from '@angular/core';

/**
 * Miniature 3D RTM floater widget. Positioned fixed at the bottom-right of the
 * viewport during bidding for RTM-eligible players.
 * Displays clean 3D mini card with attached team-themed YES/NO controls down/outside the card.
 * Upon claiming YES → shows premium "RTM Exercised Successfully" badge with mini card & tick.
 * Upon clicking NO → emits `decline` so parent hides floater for this player entirely.
 */
@Component({
  selector: 'app-rtm-floater',
  standalone: true,
  template: `
    <div class="rtm-floater-container" [style.--team-glow]="effectiveTeamGlow()" [style.--team-hex]="effectiveTeamGlow()">
      @if (isClaimed()) {
        <!-- ═══ Premium Claimed Success Card ═══ -->
        <div class="rtm-success-card animate-success-entry">
          <!-- Gold accent bar top -->
          <div class="success-bar-top"></div>

          <!-- Animated check circle -->
          <div class="success-check-ring">
            <svg class="success-check-svg" viewBox="0 0 52 52">
              <circle class="check-ring-bg" cx="26" cy="26" r="24" />
              <circle class="check-ring-stroke" cx="26" cy="26" r="24" />
              <path class="check-tick" d="M14 27l7.5 7.5L37.5 18" />
            </svg>
          </div>

          <!-- RTM hero text -->
          <div class="success-hero-text">RTM</div>
          <div class="success-label">EXERCISED</div>

          <!-- Player name -->
          <div class="success-player" [title]="playerName()">{{ playerName() }}</div>

          <!-- Gold accent bar bottom -->
          <div class="success-bar-bottom"></div>
        </div>
      } @else {
        <div class="rtm-floater-wrapper">
          <!-- Mini 3D Card -->
          <div class="rtm-card-scene" (click)="onCardClick($event)">
            <div class="rtm-card-inner" [class.active]="showPopover()">
              <div class="rtm-face rtm-back">
                <div class="rtm-bar rtm-bar-top"></div>
                <div class="rtm-back-body">
                  <span class="rtm-back-hero">RTM</span>
                  <span class="rtm-back-sub">EXERCISE</span>
                </div>
                <div class="rtm-bar rtm-bar-bottom"></div>
              </div>
            </div>
          </div>

          <!-- RTM Left indicator -->
          @if (rtmLeft() !== null) {
            <div class="rtm-left-badge">
              <span class="rtm-left-count">{{ rtmLeft() }}</span>
              <span class="rtm-left-label">RTM LEFT</span>
            </div>
          }

          <!-- Down Popover action box below the card -->
          @if (showPopover()) {
            <div class="rtm-down-popover" (click)="$event.stopPropagation()">
              <div class="popover-title">CLAIM RTM?</div>
              <div class="popover-name" [title]="playerName()">{{ playerName() }}</div>
              <div class="popover-actions">
                <button
                  type="button"
                  (click)="confirm()"
                  [disabled]="loading()"
                  class="popover-btn popover-btn-yes"
                >{{ loading() ? '…' : 'YES' }}</button>
                <button
                  type="button"
                  (click)="declineRtm()"
                  [disabled]="loading()"
                  class="popover-btn popover-btn-no"
                >NO</button>
              </div>
            </div>
          }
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
    }

    /* ═══════════════════════════════════════════
       Premium RTM Exercised Success Card
       ═══════════════════════════════════════════ */
    .rtm-success-card {
      width: 150px;
      display: flex;
      flex-direction: column;
      align-items: center;
      padding: 0;
      border-radius: 18px;
      background: linear-gradient(165deg, #0c1a2a 0%, #0a1420 40%, #081018 100%);
      border: 2px solid var(--team-glow, #fbbf24);
      box-shadow:
        0 0 30px color-mix(in srgb, var(--team-glow, #fbbf24) 40%, transparent),
        0 0 60px color-mix(in srgb, var(--team-glow, #fbbf24) 15%, transparent),
        0 12px 40px rgba(0,0,0,0.8);
      overflow: hidden;
      position: relative;
    }

    .success-bar-top, .success-bar-bottom {
      width: 100%;
      height: 3px;
      background: linear-gradient(90deg, transparent 5%, var(--team-glow, #fbbf24) 50%, transparent 95%);
      opacity: 0.8;
    }

    .success-check-ring {
      width: 40px;
      height: 40px;
      margin-top: 14px;
    }
    .success-check-svg {
      width: 100%;
      height: 100%;
    }
    .check-ring-bg {
      fill: none;
      stroke: rgba(52, 211, 153, 0.1);
      stroke-width: 2;
    }
    .check-ring-stroke {
      fill: none;
      stroke: #34d399;
      stroke-width: 2.5;
      stroke-dasharray: 151;
      stroke-dashoffset: 151;
      stroke-linecap: round;
      animation: ring-draw 0.6s 0.2s ease-out forwards;
    }
    .check-tick {
      fill: none;
      stroke: #34d399;
      stroke-width: 3;
      stroke-linecap: round;
      stroke-linejoin: round;
      stroke-dasharray: 40;
      stroke-dashoffset: 40;
      animation: tick-draw 0.4s 0.7s ease-out forwards;
    }
    @keyframes ring-draw {
      to { stroke-dashoffset: 0; }
    }
    @keyframes tick-draw {
      to { stroke-dashoffset: 0; }
    }

    .success-hero-text {
      margin-top: 8px;
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 28px;
      font-weight: 900;
      letter-spacing: 0.12em;
      line-height: 1;
      background: linear-gradient(180deg, #ffffff 0%, #fff3b0 30%, #ffd700 65%, #b8860b 100%);
      -webkit-background-clip: text;
      -webkit-text-fill-color: transparent;
      background-clip: text;
      filter: drop-shadow(0 0 8px rgba(255, 215, 0, 0.5));
    }
    .success-label {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 10px;
      font-weight: 900;
      letter-spacing: 0.18em;
      color: var(--team-glow, #fbbf24);
      text-transform: uppercase;
      margin-top: 1px;
    }

    .success-player {
      margin-top: 8px;
      padding: 0 12px;
      font-size: 11px;
      font-weight: 800;
      color: #ffffff;
      text-align: center;
      max-width: 140px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      line-height: 1.2;
    }

    .success-confirmed {
      margin-top: 8px;
      margin-bottom: 12px;
      display: flex;
      align-items: center;
      gap: 5px;
      font-size: 9px;
      font-weight: 700;
      color: #a7f3d0;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .confirmed-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: #34d399;
      box-shadow: 0 0 6px rgba(52, 211, 153, 0.7);
      animation: dot-pulse 1.5s ease-in-out infinite;
    }
    @keyframes dot-pulse {
      0%, 100% { opacity: 1; transform: scale(1); }
      50% { opacity: 0.5; transform: scale(0.85); }
    }

    .animate-success-entry {
      animation: success-pop 0.55s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards;
    }
    @keyframes success-pop {
      0% { transform: scale(0.5) translateY(20px); opacity: 0; }
      100% { transform: scale(1) translateY(0); opacity: 1; }
    }

    /* ═══════════════════════════════════════════
       RTM Left Badge (below card, before popover)
       ═══════════════════════════════════════════ */
    .rtm-left-badge {
      display: flex;
      align-items: center;
      gap: 4px;
      padding: 3px 8px;
      border-radius: 8px;
      background: rgba(10, 16, 28, 0.9);
      border: 1px solid rgba(251, 191, 36, 0.25);
      backdrop-filter: blur(8px);
    }
    .rtm-left-count {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 13px;
      font-weight: 900;
      color: #fbbf24;
    }
    .rtm-left-label {
      font-size: 8px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: rgba(255,255,255,0.5);
      text-transform: uppercase;
    }

    /* ═══════════════════════════════════════════
       Floater Wrapper & Popover
       ═══════════════════════════════════════════ */
    .rtm-floater-wrapper {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 8px;
    }

    /* Down Popover Box - below card */
    .rtm-down-popover {
      width: 140px;
      padding: 10px;
      border-radius: 14px;
      background: rgba(10, 16, 28, 0.98);
      border: 2px solid var(--team-glow, #fbbf24);
      box-shadow: 0 0 25px color-mix(in srgb, var(--team-glow, #fbbf24) 50%, transparent), 0 10px 30px rgba(0,0,0,0.9);
      backdrop-filter: blur(16px);
      display: flex;
      flex-direction: column;
      gap: 4px;
      text-align: center;
      z-index: 100;
      animation: slide-down 0.25s cubic-bezier(0.16, 1, 0.3, 1);
    }
    @keyframes slide-down {
      from { transform: translateY(-8px); opacity: 0; }
      to { transform: translateY(0); opacity: 1; }
    }
    .popover-title {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 12px; font-weight: 900; letter-spacing: 0.08em;
      color: #fff; text-transform: uppercase;
    }
    .popover-name {
      font-size: 11px; font-weight: 800; color: var(--team-glow, #fbbf24);
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .popover-actions {
      display: flex;
      gap: 6px;
      margin-top: 4px;
    }
    .popover-btn {
      flex: 1;
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 12px; font-weight: 900; letter-spacing: 0.06em;
      text-transform: uppercase; border-radius: 8px;
      padding: 7px 6px; border: none; cursor: pointer; line-height: 1;
      transition: all 0.2s ease;
    }
    .popover-btn-yes {
      background: linear-gradient(135deg, #f59e0b 0%, #fbbf24 100%) !important;
      color: #000000 !important;
      font-weight: 900 !important;
      box-shadow: 0 0 16px rgba(251, 191, 36, 0.7) !important;
    }
    .popover-btn-yes:hover { transform: translateY(-1px); scale: 1.05; }
    .popover-btn-yes:disabled { opacity: 0.6; }
    .popover-btn-no {
      background: rgba(255, 255, 255, 0.15) !important;
      color: #ffffff !important;
      border: 1px solid rgba(255, 255, 255, 0.3) !important;
      font-weight: 800 !important;
    }
    .popover-btn-no:hover { background: rgba(255, 255, 255, 0.3) !important; }

    /* ═══════════════════════════════════════════
       Clean 3D Mini Card Scene
       ═══════════════════════════════════════════ */
    .rtm-card-scene {
      width: 76px;
      height: 102px;
      perspective: 600px;
      cursor: pointer;
      filter: drop-shadow(0 10px 20px rgba(0,0,0,0.8));
      transition: transform 0.25s ease;
    }
    .rtm-card-scene:hover {
      transform: scale(1.05);
    }
    .rtm-card-inner {
      width: 100%; height: 100%; position: relative;
      transform-style: preserve-3d;
      transition: transform 0.4s ease;
    }
    .rtm-card-inner.active {
      transform: scale(1.04);
    }
    .rtm-face {
      position: absolute; inset: 0; border-radius: 14px;
      overflow: hidden; display: flex; flex-direction: column;
    }
    .rtm-back {
      background: linear-gradient(160deg, #0a1320 0%, #101c2e 55%, #080e18 100%);
      border: 2px solid var(--team-glow, #fbbf24);
      box-shadow: 0 0 20px color-mix(in srgb, var(--team-glow, #fbbf24) 50%, transparent);
      justify-content: space-between; align-items: center;
    }
    .rtm-bar {
      width: 100%; height: 4px;
      background: linear-gradient(90deg, transparent, #c9902a, #ffe566, #c9902a, transparent);
    }
    .rtm-back-body {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 2px;
    }
    .rtm-back-hero {
      font-family: 'Barlow Condensed', sans-serif; font-size: 24px; font-weight: 900;
      letter-spacing: 0.1em;
      background: linear-gradient(180deg, #ffffff 0%, #fff3b0 30%, #ffd700 65%, #b8860b 100%);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
      filter: drop-shadow(0 0 6px rgba(255, 215, 0, 0.6)); line-height: 1;
    }
    .rtm-back-sub {
      font-size: 9px; font-weight: 800; letter-spacing: 0.08em; text-transform: uppercase;
      color: var(--team-glow, #fbbf24); text-align: center; line-height: 1.1;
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
  exercise = output<void>();
  decline = output<void>();

  protected readonly showPopover = signal(false);

  protected readonly effectiveTeamGlow = computed(() => {
    const g = this.teamGlow() || this.teamHex();
    if (g && typeof g === 'string' && g.trim().startsWith('#') && g.trim().length >= 4) {
      return g.trim();
    }
    return '#fbbf24';
  });

  @HostListener('document:click')
  onDocumentClick(): void {
    this.showPopover.set(false);
  }

  protected onCardClick(event: MouseEvent): void {
    event.stopPropagation();
    if (!this.isClaimed()) {
      this.showPopover.set(!this.showPopover());
    }
  }

  protected confirm(): void {
    this.showPopover.set(false);
    this.exercise.emit();
  }

  protected declineRtm(): void {
    this.showPopover.set(false);
    this.decline.emit();
  }
}


