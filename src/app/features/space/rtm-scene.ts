import {
  Component, computed, effect, ElementRef, input, OnDestroy, OnInit,
  output, signal, untracked, viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AuctionPlayer, IPL_TEAMS, RtmState } from '../../models/auction.model';

const TEAM_THEME: Record<string, { hex: string; glow: string; stampBg: string; stampColor: string }> = {
  CSK:  { hex: '#c9902a', glow: '#fbbf24', stampBg: 'rgba(251,191,36,0.22)', stampColor: '#fef08a' },
  MI:   { hex: '#004f91', glow: '#38bdf8', stampBg: 'rgba(56,189,248,0.22)', stampColor: '#bae6fd' },
  RCB:  { hex: '#dc2626', glow: '#ff4d4d', stampBg: 'rgba(239,68,68,0.22)', stampColor: '#fca5a5' },
  KKR:  { hex: '#3a225d', glow: '#c084fc', stampBg: 'rgba(192,132,252,0.22)', stampColor: '#e9d5ff' },
  RR:   { hex: '#254aa5', glow: '#f472b6', stampBg: 'rgba(244,114,182,0.22)', stampColor: '#fbcfe8' },
  GT:   { hex: '#0b4d8c', glow: '#22d3ee', stampBg: 'rgba(34,211,238,0.22)', stampColor: '#cffaff' },
  LSG:  { hex: '#0057a3', glow: '#38bdf8', stampBg: 'rgba(56,189,248,0.22)', stampColor: '#bae6fd' },
  DC:   { hex: '#002c77', glow: '#60a5fa', stampBg: 'rgba(96,165,250,0.22)', stampColor: '#bfdbfe' },
  PBKS: { hex: '#d71920', glow: '#fb923c', stampBg: 'rgba(251,146,60,0.22)', stampColor: '#ffedd5' },
  SRH:  { hex: '#f26522', glow: '#f97316', stampBg: 'rgba(249,115,22,0.22)', stampColor: '#ffedd5' },
};
const SPARK_CHARS = ['✦', '✧', '⋆', '✴', '·'];

@Component({
  selector: 'app-rtm-scene',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="rtm-overlay">
      <div class="rtm-backdrop"></div>

      <!-- Aurora rings -->
      <div class="aurora-ring aurora-ring-1" [style.background]="auroraRingBg()"></div>
      <div class="aurora-ring aurora-ring-2" [style.background]="auroraRingBg()"></div>
      <div class="aurora-ring aurora-ring-3" [style.background]="auroraRingBg()"></div>

      <!-- Particle container -->
      <div class="ptcl" #ptcl></div>

      <!-- 3D FLIP CARD -->
      <div class="card-scene" [style.--glow]="theme().glow" [style.--hex]="theme().hex"
           [style.--stamp-bg]="theme().stampBg" [style.--stamp-color]="theme().stampColor">
        <div class="card-inner" [class.flipped]="flipped()">

          <!-- BACK FACE -->
          <div class="card-face card-back-style">
            <div class="back-topbar"></div>
            <div class="back-header">
              <div class="back-year">SEASON 2026</div>
              <div class="back-title">IPL AUCTION</div>
              <div class="back-divider"></div>
            </div>
            <div class="back-center-hero">
              <div class="back-rtm-hero">RTM</div>
              <div class="back-arena-sculpture">AUCTION ARENA</div>
            </div>
            <div class="back-footer-block">
              <div class="back-rtm-title">Right to Match Card</div>
              <div class="back-rtm-sub">Official RTM Privilege</div>
            </div>
            <div class="back-rtm-fill">
              @for (w of rtmWords; track w) { <span class="rtm-word">RTM</span> }
            </div>
            <div class="back-bottombar"></div>
          </div>

          <!-- FRONT FACE -->
          <div class="card-face card-front-style">
            <div class="front-content">
              <div class="front-header">
                <div class="front-rtm-label">RIGHT TO MATCH CARD</div>
              </div>
              <div class="gold-line"></div>

              <div class="logo-area">
                <div class="rtm-stamp" [class.stamp-active]="stampActive()">{{ stampText() }}</div>

                <div class="team-logo-glow-wrap">
                  <div class="team-logo-box">
                    <img [src]="teamLogoUrl()" [alt]="claimantTeamName()" class="team-logo-img" />
                  </div>
                </div>
                <div class="team-name-block">
                  <div class="team-full-name">{{ claimantTeamName() }}</div>
                  <div class="rtm-card-tag">RTM Card</div>
                </div>
              </div>

              <div class="gold-line-bottom"></div>

              <div class="player-row">
                <div class="player-photo-wrap">
                  <img [src]="player().photoUrl" [alt]="player().name" class="player-photo-img" />
                </div>
                <div class="player-info">
                  <div class="pname">{{ player().name }}</div>
                  <div class="prole">{{ player().role }}</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- CAPTION + PHASE UI -->
      <div class="rtm-caption">
        @switch (rtm().phase) {
          @case ('COUNTER_PENDING') {
            <div class="cap-title">RTM COUNTER PHASE</div>
            <div class="cap-sub">
              Highest Bid: <span class="text-amber-300 font-black font-mono">{{ formatPrice(rtm().originalBid) }}</span> —
              <span class="text-white font-bold">{{ rtm().claimantTeamName }}</span> exercised RTM
            </div>
          }

          @case ('DECISION_PENDING') {
            <div class="cap-title">RTM DECISION TIME</div>
            <div class="cap-sub">
              <span class="text-white font-bold">{{ rtm().winnerName }}</span> counter offer:
              <span class="text-amber-300 font-black font-mono">{{ formatPrice(rtm().counterAmount) }}</span>
            </div>
          }

          @case ('RESOLVED_MATCHED') {
            <div class="cap-title cap-success">RTM SUCCESSFUL</div>
            <div class="cap-sub">
              <span class="text-white font-bold">{{ rtm().claimantTeamName }}</span> matched —
              {{ player().name }} joins for <span class="text-amber-300 font-black font-mono">{{ formatPrice(rtm().counterAmount ?? rtm().originalBid) }}</span>
            </div>
          }

          @case ('RESOLVED_DECLINED') {
            <div class="cap-title">RTM DECLINED</div>
            <div class="cap-sub">
              <span class="text-white font-bold">{{ rtm().winnerName || rtm().claimantTeamName }}</span> keeps {{ player().name }} for
              <span class="text-amber-300 font-black font-mono">{{ formatPrice(rtm().counterAmount ?? rtm().originalBid) }}</span>
            </div>
          }
        }
      </div>

      <!-- COUNTDOWN BAR -->
      <div class="countdown-bar">
        <div class="countdown-fill" [style.width.%]="countdownPct()" [style.transition]="'width 0.25s linear'"></div>
      </div>

      @if (countdownSeconds() !== null) {
        <div class="countdown-text" [class.urgent]="countdownSeconds()! <= 5">{{ countdownSeconds() }}s</div>
      }
    </div>
  `,
  styles: [`
    :host { display: block; width: 100%; height: 100%; min-height: 0; }

    .rtm-overlay {
      position: relative; width: 100%; height: 100%; min-height: 400px;
      display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 16px;
      overflow: hidden; border-radius: 16px;
      background: radial-gradient(ellipse at 50% 50%, rgba(20,10,4,0.98) 0%, rgba(3,6,15,0.99) 100%);
    }

    .rtm-backdrop {
      position: absolute; inset: 0;
      background: radial-gradient(ellipse at 50% 50%, rgba(20,10,4,0.98) 0%, rgba(3,6,15,0.99) 100%);
    }

    /* Aurora rings */
    .aurora-ring {
      position: absolute; border-radius: 50%; pointer-events: none;
      animation: aurora-pulse 3s ease-in-out infinite;
    }
    .aurora-ring-1 { width: 500px; height: 500px; top: 50%; left: 50%; transform: translate(-50%,-50%); }
    .aurora-ring-2 { width: 700px; height: 700px; top: 50%; left: 50%; transform: translate(-50%,-50%); animation-delay: .9s; }
    .aurora-ring-3 { width: 950px; height: 950px; top: 50%; left: 50%; transform: translate(-50%,-50%); animation-delay: 1.8s; }
    @keyframes aurora-pulse {
      0%,100% { opacity: .55; transform: translate(-50%,-50%) scale(1); }
      50%     { opacity: 1;   transform: translate(-50%,-50%) scale(1.08); }
    }

    .ptcl { position: absolute; inset: 0; pointer-events: none; overflow: hidden; }

    /* Particle keyframes */
    @keyframes sparkle-twinkle {
      0%,100% { opacity: 0; transform: scale(0.2) rotate(0deg); }
      30%     { opacity: .3; }
      55%     { opacity: 1; transform: scale(1.1) rotate(160deg); }
      80%     { opacity: .3; }
    }
    @keyframes orb-float {
      0%   { transform: translateY(0) scale(1); opacity: 0; }
      10%  { opacity: 1; }
      50%  { transform: translateY(-70px) translateX(14px) scale(1.15); }
      90%  { opacity: .8; }
      100% { transform: translateY(-150px) translateX(-8px) scale(.5); opacity: 0; }
    }
    @keyframes streak-fall {
      0%   { opacity: 0; transform: scaleY(.4); }
      20%  { opacity: 1; }
      80%  { opacity: 1; }
      100% { opacity: 0; transform: scaleY(1.6) translateY(60px); }
    }
    @keyframes dust-exp {
      0%   { transform: translate(0,0) scale(1); opacity: 1; }
      60%  { opacity: .8; }
      100% { transform: translate(var(--tx),var(--ty)) scale(.15); opacity: 0; }
    }

    /* ═══ 3D CARD ═══ */
    .card-scene {
      position: relative; z-index: 10;
      width: 260px; height: 370px;
      perspective: 1200px;
    }
    @media (min-width: 768px) {
      .card-scene { width: 310px; height: 440px; }
    }

    .card-inner {
      width: 100%; height: 100%; position: relative;
      transform-style: preserve-3d;
      transform: rotateY(0deg);
      transition: transform 1.1s cubic-bezier(0.22, 1, 0.36, 1);
    }
    .card-inner.flipped { transform: rotateY(180deg); }

    .card-face {
      position: absolute; inset: 0; border-radius: 20px;
      backface-visibility: hidden; -webkit-backface-visibility: hidden;
    }

    /* ── BACK FACE ── */
    .card-back-style {
      width: 100%; height: 100%; position: absolute; inset: 0; border-radius: 20px;
      background: linear-gradient(160deg, #0a1320 0%, #101c2e 50%, #080e18 100%);
      border: 2px solid rgba(251,191,36,0.6);
      box-shadow: 0 0 25px rgba(251,191,36,0.4), 0 0 60px rgba(201,144,42,0.3), 0 40px 80px rgba(0,0,0,0.9);
      overflow: hidden; display: flex; flex-direction: column; justify-content: space-between;
    }
    .card-back-style::before {
      content: ''; position: absolute; inset: 0;
      background-image: repeating-linear-gradient(-45deg,rgba(201,144,42,0.05) 0px,rgba(201,144,42,0.05) 1px,transparent 1px,transparent 18px);
    }

    .back-topbar {
      height: 4px;
      background: linear-gradient(90deg, transparent 0%, #c9902a 30%, #ffe566 50%, #c9902a 70%, transparent 100%);
      position: relative; z-index: 2;
    }
    .back-header {
      padding: 18px 16px 8px; display: flex; flex-direction: column; align-items: center; gap: 4px;
      position: relative; z-index: 2;
    }
    .back-year {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 10px; font-weight: 700; letter-spacing: 0.38em; text-transform: uppercase;
      color: rgba(201,144,42,0.75);
    }
    .back-title {
      font-family: 'Bebas Neue', sans-serif;
      font-size: 26px; letter-spacing: 0.1em;
      background: linear-gradient(90deg, #c9902a 0%, #ffe566 35%, #fff 50%, #ffe566 65%, #c9902a 100%);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
      filter: drop-shadow(0 0 10px rgba(255,229,102,0.45)); line-height: 1;
    }
    .back-divider {
      width: 82%; height: 1px;
      background: linear-gradient(90deg, transparent, rgba(201,144,42,0.6), transparent);
      margin-top: 4px;
    }
    .back-center-hero {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
      padding: 8px 16px; position: relative; z-index: 5; gap: 4px;
    }
    .back-rtm-hero {
      font-family: 'Bebas Neue', sans-serif; font-size: 70px; line-height: 0.85; letter-spacing: 0.1em;
      background: linear-gradient(180deg, #ffffff 0%, #fff3b0 25%, #ffd700 60%, #b8860b 100%);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
      filter: drop-shadow(0 0 28px rgba(255,215,0,0.65)); text-align: center;
    }
    .back-arena-sculpture {
      font-family: 'Cinzel', serif; font-style: italic; font-size: 16px; font-weight: 700;
      letter-spacing: 0.18em; text-transform: uppercase;
      background: linear-gradient(135deg, #ffffff 0%, #ffe566 40%, #c9902a 75%, #ffffff 100%);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
      filter: drop-shadow(0 2px 10px rgba(255,229,102,0.5)); margin-top: 2px;
    }
    .back-footer-block {
      padding: 8px 16px 18px; display: flex; flex-direction: column; align-items: center; gap: 4px;
      position: relative; z-index: 5;
    }
    .back-rtm-title {
      font-family: 'Bebas Neue', sans-serif; font-size: 18px; letter-spacing: 0.16em; text-align: center;
      background: linear-gradient(90deg, #c9902a 0%, #ffe566 35%, #fff 50%, #ffe566 65%, #c9902a 100%);
      -webkit-background-clip: text; -webkit-text-fill-color: transparent; background-clip: text;
      filter: drop-shadow(0 0 8px rgba(255,229,102,0.4)); line-height: 1;
    }
    .back-rtm-sub {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 9px; font-weight: 700; letter-spacing: 0.36em; text-transform: uppercase;
      color: rgba(201,144,42,0.7); text-align: center;
    }
    .back-rtm-fill {
      position: absolute; inset: 0; overflow: hidden;
      display: flex; flex-wrap: wrap; align-content: center; justify-content: center;
      gap: 8px; padding: 20px; pointer-events: none; z-index: 1;
      mask-image: radial-gradient(circle at 50% 50%, transparent 20%, rgba(0,0,0,0.6) 80%);
      opacity: 0.4;
    }
    .rtm-word {
      font-family: 'Bebas Neue', sans-serif; font-size: 20px; letter-spacing: 0.12em;
      color: rgba(201,144,42,0.08); white-space: nowrap; user-select: none;
    }
    .back-bottombar {
      height: 3px;
      background: linear-gradient(90deg, transparent 0%, #c9902a 30%, #ffe566 50%, #c9902a 70%, transparent 100%);
      position: relative; z-index: 2; opacity: 0.8;
    }

    /* ── FRONT FACE ── */
    .card-front-style {
      width: 100%; height: 100%; position: absolute; inset: 0; border-radius: 20px;
      overflow: hidden; transform: rotateY(-180deg);
      border: 2px solid var(--glow, #fbbf24);
      background: linear-gradient(165deg, rgba(251,191,36,0.1) 0%, rgba(10,16,28,0.97) 30%, rgba(10,16,28,0.99) 100%);
      box-shadow: 0 0 0 1.5px var(--glow), 0 0 25px color-mix(in srgb, var(--glow) 53%, transparent),
                  0 0 60px color-mix(in srgb, var(--glow) 27%, transparent),
                  0 0 120px color-mix(in srgb, var(--hex) 20%, transparent),
                  0 40px 90px rgba(0,0,0,.85);
    }
    .card-front-style::before {
      content: ''; position: absolute; inset: 0;
      background: linear-gradient(108deg, transparent 32%, rgba(251,191,36,0.15) 46%, rgba(255,255,255,0.1) 50%, rgba(251,191,36,0.15) 54%, transparent 68%);
      transform: translateX(-140%);
      animation: gold-sweep 3.2s ease-in-out 1.2s infinite; pointer-events: none;
    }
    @keyframes gold-sweep { 0%{transform:translateX(-140%);} 100%{transform:translateX(230%);} }

    .card-front-style::after {
      content: ''; position: absolute; top: 0; left: 0; right: 0; height: 2px;
      background: linear-gradient(90deg, transparent, var(--glow), #fef3c7, var(--glow), transparent);
      opacity: .9;
    }

    .front-content {
      position: relative; z-index: 2;
      display: flex; flex-direction: column; height: 100%; padding: 18px 18px 16px;
    }
    .front-header { margin-bottom: 8px; text-align: left; }
    .front-rtm-label {
      font-family: 'Bebas Neue', sans-serif; font-size: 18px; letter-spacing: 0.12em;
      color: rgba(255,255,255,0.95); filter: drop-shadow(0 0 8px rgba(255,255,255,0.3));
      line-height: 1; white-space: nowrap;
    }
    .gold-line {
      height: 1px;
      background: linear-gradient(90deg, rgba(251,191,36,0.4), rgba(251,191,36,0.1), transparent);
      margin-bottom: 12px;
    }

    .logo-area {
      flex: 1; display: flex; flex-direction: column; align-items: center; justify-content: center;
      gap: 10px; position: relative; width: 100%;
    }

    /* Stamp */
    .rtm-stamp {
      position: absolute; top: 8px; left: 6px; z-index: 15;
      padding: 3px 8px; border-radius: 5px;
      border: 1.5px solid var(--stamp-color, #fbbf24);
      background: var(--stamp-bg, rgba(251,191,36,0.18));
      color: var(--stamp-color, #fef08a);
      font-family: 'Bebas Neue', sans-serif; font-size: 11px; letter-spacing: 0.12em;
      box-shadow: 0 0 14px color-mix(in srgb, var(--glow) 50%, transparent);
      white-space: nowrap; opacity: 0; transform: scale(2.6) rotate(-20deg); pointer-events: none;
    }
    .rtm-stamp.stamp-active {
      animation: stamp-slam 0.42s cubic-bezier(0.175,0.885,0.32,1.25) forwards;
    }
    @keyframes stamp-slam {
      0%   { opacity: 0; transform: scale(2.6) rotate(-28deg); filter: blur(4px); }
      70%  { opacity: 1; transform: scale(0.92) rotate(-16deg); filter: blur(0); }
      85%  { transform: scale(1.08) rotate(-22deg); }
      100% { opacity: 1; transform: scale(1) rotate(-20deg);
             filter: drop-shadow(0 0 14px color-mix(in srgb, var(--glow) 75%, transparent)); }
    }

    .team-logo-glow-wrap {
      position: relative; width: 100px; height: 100px;
    }
    .team-logo-glow-wrap::before {
      content: ''; position: absolute; inset: -10px; border-radius: 28px;
      background: radial-gradient(circle, color-mix(in srgb, var(--glow) 38%, transparent), transparent 70%);
      animation: logo-pulse 2.2s ease-in-out infinite;
    }
    @keyframes logo-pulse {
      0%,100% { opacity: .6; transform: scale(1); }
      50%     { opacity: 1; transform: scale(1.08); }
    }
    .team-logo-box {
      width: 100px; height: 100px; border-radius: 20px;
      display: flex; align-items: center; justify-content: center; padding: 12px;
      position: relative; overflow: hidden;
      box-shadow: 0 8px 30px rgba(0,0,0,0.6);
      background: rgba(255,255,255,0.04); border: 1px solid rgba(255,255,255,0.12);
    }
    .team-logo-box::after {
      content: ''; position: absolute; inset: 0; border-radius: 20px;
      background: linear-gradient(135deg, rgba(255,255,255,0.1) 0%, transparent 55%);
    }
    .team-logo-img { width: 100%; height: 100%; object-fit: contain; position: relative; z-index: 1; }

    .team-name-block { text-align: center; }
    .team-full-name {
      font-family: 'Bebas Neue', sans-serif; font-size: 20px; letter-spacing: 0.07em;
      color: #fff; line-height: 1.15; filter: drop-shadow(0 0 8px rgba(255,255,255,0.2));
    }
    .rtm-card-tag {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 9px; font-weight: 700; letter-spacing: 0.32em; text-transform: uppercase;
      color: rgba(251,191,36,0.75); margin-top: 4px;
    }
    .gold-line-bottom {
      height: 1px;
      background: linear-gradient(90deg, transparent, rgba(251,191,36,0.3), transparent);
      margin: 12px 0 10px;
    }

    /* Player row */
    .player-row { display: flex; align-items: center; gap: 10px; position: relative; width: 100%; }
    .player-photo-wrap {
      width: 44px; height: 44px; border-radius: 12px; overflow: hidden;
      border: 1.5px solid rgba(255,255,255,0.18); background: rgba(255,255,255,0.05); flex-shrink: 0;
    }
    .player-photo-img { width: 100%; height: 100%; object-fit: cover; object-position: top; }
    .player-info { flex: 1; min-width: 0; }
    .pname {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 15px; font-weight: 800; letter-spacing: 0.04em;
      color: #fff; line-height: 1.2; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .prole {
      font-family: 'Inter', sans-serif;
      font-size: 8px; font-weight: 600; letter-spacing: 0.08em;
      color: rgba(148,163,184,0.7); margin-top: 2px; text-transform: uppercase;
    }

    /* ── CAPTION / PHASE UI ── */
    .rtm-caption {
      position: relative; z-index: 10; text-align: center; max-width: 340px; padding: 0 12px;
    }
    .cap-title {
      font-family: 'Bebas Neue', sans-serif;
      font-size: 15px; letter-spacing: 0.38em; color: #fbbf24;
      filter: drop-shadow(0 0 10px rgba(251,191,36,0.5));
    }
    .cap-success { color: #34d399 !important; filter: drop-shadow(0 0 10px rgba(52,211,153,0.5)) !important; }
    .cap-sub {
      font-family: 'Barlow Condensed', sans-serif;
      font-size: 11px; font-weight: 500; letter-spacing: 0.06em;
      color: rgba(148,163,184,0.75); margin-top: 4px; line-height: 1.4;
    }

    .waiting-msg {
      margin-top: 8px; font-size: 10px; font-weight: 700; color: rgba(148,163,184,0.6);
      animation: pulse 2s ease-in-out infinite;
      font-family: 'Barlow Condensed', sans-serif; letter-spacing: 0.04em;
    }
    @keyframes pulse { 0%,100% { opacity: 1; } 50% { opacity: 0.5; } }

    /* Counter form */
    .counter-form { margin-top: 10px; display: flex; flex-direction: column; align-items: center; gap: 6px; }
    .counter-input-row { display: flex; align-items: center; gap: 6px; }
    .counter-input {
      width: 110px; border-radius: 10px; border: 1px solid rgba(251,191,36,0.4);
      background: rgba(10,15,30,0.9); padding: 6px 8px; text-align: center;
      font-family: monospace; font-size: 14px; font-weight: 900; color: #fff;
      outline: none;
    }
    .counter-input:focus { border-color: #fbbf24; }
    .counter-submit-btn {
      border-radius: 10px; background: #f59e0b; padding: 6px 12px;
      font-family: 'Barlow Condensed', sans-serif; font-size: 11px; font-weight: 800;
      letter-spacing: 0.1em; text-transform: uppercase; color: #0a0f1a; border: none; cursor: pointer;
    }
    .counter-submit-btn:disabled { opacity: 0.5; cursor: not-allowed; }
    .counter-err { font-size: 9px; font-weight: 700; color: #f87171; }
    .counter-hint { font-size: 8px; color: rgba(148,163,184,0.5); }

    /* Decision buttons */
    .decision-btns { margin-top: 10px; display: flex; gap: 10px; justify-content: center; }
    .btn-match {
      border-radius: 10px; background: #10b981; padding: 8px 20px;
      font-family: 'Barlow Condensed', sans-serif; font-size: 13px; font-weight: 800;
      letter-spacing: 0.12em; text-transform: uppercase; color: #0a0f1a; border: none; cursor: pointer;
    }
    .btn-match:disabled { opacity: 0.5; }
    .btn-decline {
      border-radius: 10px; background: transparent; border: 1px solid rgba(148,163,184,0.3);
      padding: 8px 20px;
      font-family: 'Barlow Condensed', sans-serif; font-size: 13px; font-weight: 800;
      letter-spacing: 0.12em; text-transform: uppercase; color: #cbd5e1; cursor: pointer;
    }
    .btn-decline:disabled { opacity: 0.5; }

    /* Countdown bar */
    .countdown-bar {
      position: relative; z-index: 10; width: 200px; height: 3px;
      border-radius: 999px; background: rgba(255,255,255,0.06); overflow: hidden;
    }
    .countdown-fill {
      height: 100%; width: 100%; border-radius: 999px;
      background: linear-gradient(90deg, #fbbf24, #f97316);
      box-shadow: 0 0 10px rgba(251,191,36,0.65);
    }
    .countdown-text {
      position: relative; z-index: 10;
      font-family: monospace; font-size: 22px; font-weight: 900; color: #fbbf24;
      filter: drop-shadow(0 0 8px rgba(251,191,36,0.5));
    }
    .countdown-text.urgent { color: #f87171; filter: drop-shadow(0 0 8px rgba(248,113,113,0.5)); }

    /* Responsive for mobile */
    @media (max-width: 767px) {
      .rtm-overlay { min-height: 350px; gap: 10px; }
      .card-scene { width: 220px; height: 310px; }
      .back-rtm-hero { font-size: 55px; }
      .back-title { font-size: 20px; }
      .back-arena-sculpture { font-size: 12px; }
      .front-rtm-label { font-size: 14px; }
      .team-logo-glow-wrap, .team-logo-box { width: 75px; height: 75px; }
      .team-full-name { font-size: 16px; }
      .pname { font-size: 13px; }
      .aurora-ring-1 { width: 300px; height: 300px; }
      .aurora-ring-2 { width: 450px; height: 450px; }
      .aurora-ring-3 { width: 600px; height: 600px; }
    }
  `],
})
export class RtmSceneComponent implements OnInit, OnDestroy {
  rtm = input.required<RtmState>();
  player = input.required<AuctionPlayer>();
  isWinner = input<boolean>(false);
  isClaimant = input<boolean>(false);
  myBudget = input<number>(0);
  submittingCounter = input<boolean>(false);
  deciding = input<boolean>(false);

  submitCounter = output<number>();
  decide = output<'ACCEPT' | 'DECLINE'>();

  protected counterInput: number | null = null;
  protected readonly countdownSeconds = signal<number | null>(null);
  protected readonly countdownPct = signal(100);
  protected readonly flipped = signal(false);
  protected readonly stampActive = signal(false);
  private tickHandle: any = null;
  private orbI: any = null;
  private streakI: any = null;
  private sparkI: any = null;

  protected readonly rtmWords = Array.from({ length: 36 }, (_, i) => i);

  private readonly ptclRef = viewChild<ElementRef<HTMLDivElement>>('ptcl');

  protected readonly theme = computed(() => {
    const teamId = this.rtm().claimantTeamId;
    return TEAM_THEME[teamId] || { hex: '#c9902a', glow: '#fbbf24', stampBg: 'rgba(251,191,36,0.22)', stampColor: '#fef08a' };
  });

  protected readonly auroraRingBg = computed(() => {
    const t = this.theme();
    return `radial-gradient(circle, ${t.glow}30 0%, ${t.hex}15 40%, transparent 70%)`;
  });

  protected readonly teamLogoUrl = computed(() => {
    const team = IPL_TEAMS.find(t => t.id === this.rtm().claimantTeamId);
    return team?.logoUrl || '';
  });

  protected readonly claimantTeamName = computed(() => {
    const team = IPL_TEAMS.find(t => t.id === this.rtm().claimantTeamId);
    return team?.name || this.rtm().claimantTeamName;
  });

  protected readonly stampText = computed(() => {
    const phase = this.rtm().phase;
    if (phase === 'RESOLVED_MATCHED') return 'RTM MATCHED';
    if (phase === 'RESOLVED_DECLINED') return 'RTM DECLINED';
    return 'RTM EXERCISED';
  });

  protected readonly counterError = computed(() => {
    const amount = this.counterInput;
    if (amount === null || amount === undefined || Number.isNaN(amount)) return 'Enter a price.';
    const min = this.rtm().originalBid ?? 0;
    if (amount < min) return `Must be at least ${this.formatPrice(min)}.`;
    if (amount > this.myBudget()) return 'Exceeds your remaining budget.';
    return '';
  });

  constructor() {
    effect(() => {
      const rtm = this.rtm();
      const deadline = rtm.phase === 'COUNTER_PENDING' ? rtm.counterDeadline
        : rtm.phase === 'DECISION_PENDING' ? rtm.decisionDeadline
        : null;

      untracked(() => {
        if (rtm.phase === 'COUNTER_PENDING' && this.counterInput === null) {
          this.counterInput = rtm.originalBid;
        }
        this.restartCountdown(deadline);
      });
    });
  }

  ngOnInit(): void {
    this.triggerReveal();
  }

  private triggerReveal(): void {
    this.flipped.set(false);
    this.stampActive.set(false);
    this.startParticles();

    setTimeout(() => {
      this.flipped.set(true);
      setTimeout(() => this.stampActive.set(true), 550);
      setTimeout(() => this.spawnDustRing(), 250);
      setTimeout(() => this.spawnDustRing(), 550);
    }, 420);
  }

  private startParticles(): void {
    this.stopParticles();
    this.orbI = setInterval(() => this.spawnOrb(), 230);
    this.streakI = setInterval(() => this.spawnStreak(), 330);
    this.sparkI = setInterval(() => this.spawnSpark(), 140);
  }

  private stopParticles(): void {
    clearInterval(this.orbI);
    clearInterval(this.streakI);
    clearInterval(this.sparkI);
  }

  private get ptclEl(): HTMLDivElement | null {
    return this.ptclRef()?.nativeElement ?? null;
  }

  private spawnOrb(): void {
    const el = this.ptclEl;
    if (!el) return;
    const t = this.theme();
    const o = document.createElement('div');
    const sz = 4 + Math.random() * 10;
    const x = 15 + Math.random() * 70;
    const sy = 55 + Math.random() * 30;
    const dur = 3 + Math.random() * 4;
    const del = Math.random();
    const a = .3 + Math.random() * .5;
    const aHex = Math.round(a * 255).toString(16).padStart(2, '0');
    o.style.cssText = `position:absolute;width:${sz}px;height:${sz}px;border-radius:50%;left:${x}%;top:${sy}%;background:radial-gradient(circle,${t.glow}${aHex},rgba(251,191,36,${a * .4}));box-shadow:0 0 ${sz * 2.5}px ${t.glow};animation:orb-float ${dur}s ${del}s linear forwards;pointer-events:none;`;
    el.appendChild(o);
    setTimeout(() => o.remove(), (dur + del) * 1000 + 200);
  }

  private spawnStreak(): void {
    const el = this.ptclEl;
    if (!el) return;
    const s = document.createElement('div');
    const x = 5 + Math.random() * 90;
    const y = 10 + Math.random() * 70;
    const h = 25 + Math.random() * 55;
    const dur = 1.4 + Math.random() * 2;
    const del = Math.random() * .5;
    const op = .2 + Math.random() * .35;
    s.style.cssText = `position:absolute;width:1.5px;height:${h}px;left:${x}%;top:${y}%;background:linear-gradient(to bottom,transparent,rgba(251,191,36,${op}),transparent);animation:streak-fall ${dur}s ${del}s linear forwards;pointer-events:none;`;
    el.appendChild(s);
    setTimeout(() => s.remove(), (dur + del) * 1000 + 200);
  }

  private spawnSpark(): void {
    const el = this.ptclEl;
    if (!el) return;
    const t = this.theme();
    const sp = document.createElement('span');
    const x = 5 + Math.random() * 90;
    const y = 5 + Math.random() * 90;
    const sz = 9 + Math.random() * 15;
    const dur = 1.2 + Math.random() * 2;
    const del = Math.random() * .8;
    const cols = [t.glow, '#fbbf24', '#fef3c7', '#ffffff', t.stampColor];
    const col = cols[Math.floor(Math.random() * cols.length)];
    sp.textContent = SPARK_CHARS[Math.floor(Math.random() * SPARK_CHARS.length)];
    sp.style.cssText = `position:absolute;font-size:${sz}px;left:${x}%;top:${y}%;color:${col};text-shadow:0 0 ${sz * 1.5}px ${col};line-height:1;animation:sparkle-twinkle ${dur}s ${del}s ease-in-out forwards;pointer-events:none;`;
    el.appendChild(sp);
    setTimeout(() => sp.remove(), (dur + del) * 1000 + 200);
  }

  private spawnDustRing(): void {
    const el = this.ptclEl;
    if (!el) return;
    const t = this.theme();
    for (let i = 0; i < 24; i++) {
      const d = document.createElement('div');
      const ang = (i / 24) * 360;
      const dist = 140 + Math.random() * 70;
      const sz = 3 + Math.random() * 5;
      const rad = (ang * Math.PI) / 180;
      const tx = Math.cos(rad) * dist;
      const ty = Math.sin(rad) * dist;
      const dur = 1.1 + Math.random() * .8;
      const col = i % 3 === 0 ? '#fef3c7' : i % 3 === 1 ? t.glow : '#fbbf24';
      d.style.cssText = `position:absolute;width:${sz}px;height:${sz}px;border-radius:50%;left:calc(50% - ${sz / 2}px);top:calc(50% - ${sz / 2}px);background:${col};box-shadow:0 0 ${sz * 3}px ${col};animation:dust-exp ${dur}s ease-out forwards;--tx:${tx}px;--ty:${ty}px;pointer-events:none;`;
      el.appendChild(d);
      setTimeout(() => d.remove(), dur * 1000 + 200);
    }
  }

  private restartCountdown(deadline: number | null): void {
    if (this.tickHandle) {
      clearInterval(this.tickHandle);
      this.tickHandle = null;
    }
    if (!deadline) {
      this.countdownSeconds.set(null);
      this.countdownPct.set(0);
      return;
    }
    const totalMs = 20000;
    let lastSec: number | null = null;
    const tick = () => {
      const remainMs = Math.max(0, deadline - Date.now());
      const sec = Math.ceil(remainMs / 1000);
      this.countdownSeconds.set(sec);
      this.countdownPct.set(Math.max(0, (remainMs / totalMs) * 100));

      if (sec !== lastSec) {
        lastSec = sec;
        if (sec <= 3 && sec > 0) {
          this.playWarningSound();
        }
      }

      if (remainMs <= 0 && this.tickHandle) {
        clearInterval(this.tickHandle);
        this.tickHandle = null;
      }
    };
    tick();
    this.tickHandle = setInterval(tick, 250);
  }

  private playWarningSound(): void {
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1500, ctx.currentTime);
      gain.gain.setValueAtTime(0.1, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.09);
    } catch {
      // Audio context ignore
    }
  }

  protected onSubmitCounter(): void {
    if (this.counterError() || this.counterInput === null) return;
    this.submitCounter.emit(this.counterInput);
  }

  ngOnDestroy(): void {
    if (this.tickHandle) clearInterval(this.tickHandle);
    this.stopParticles();
  }

  protected formatPrice(lakhs: number | null | undefined): string {
    const v = lakhs ?? 0;
    if (v >= 100) return `${(v / 100).toFixed(2)} Cr`;
    return `${v} Lakhs`;
  }
}
