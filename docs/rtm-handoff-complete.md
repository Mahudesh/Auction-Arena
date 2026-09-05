# RTM (Right to Match) Feature — Complete Handoff Document

Project: **Auction Arena** — an IPL fantasy auction web app built with **Angular 20** (standalone components, signals-based state, no NgRx) + **Firebase** (Cloud Firestore for durable state, Realtime Database/RTDB for ephemeral bidding/chat). Located at `/Users/mahudesh/Code Vibe/collab-platform`.

This document covers EVERYTHING about the RTM feature — what the user asked for, the technical design, what's implemented, what's NOT done, and the exact UI requirements with the visual reference. Give this entire file to another AI to continue.

---

## 1. PRODUCT REQUIREMENTS (all confirmed with the user)

### 1.1 Core RTM Logic

1. **Eligibility is player-specific.** Each player in `public/data/players.json` may have a `previousTeamId` field (225/626 players have one). Only the franchise matching that ID can RTM that player. If no room participant picked that franchise, RTM is silently unavailable.

2. **5 RTM cards per franchise** for the whole auction. Sub-limit: at most 2 of the 5 can be spent on `cappedStatus === 'Uncapped' && nationality === 'India'` players.

3. **Cards consumed ONLY on a successful match.** Decline/auto-decline = card NOT spent.

4. **Timing**: the eligible franchise can invoke RTM at any point while the player is on the block (from bidding start until SOLD). A **floating mini flip-card** appears at the bottom-right of that franchise's row in the Franchises panel (column 3). If they never click it before the player sells, the window closes.

5. If ineligible (cards exhausted, sub-cap reached), show a **private** reason banner only to that user.

6. **The negotiation sequence** (when someone ELSE is the natural winner — if the claimant IS the winner, it's a completely normal sale, no card consumed):
   - a. Winner sees: "Player sold to you for ₹X — [claimant team] wants to match. Enter your final price." 20s timer.
   - b. Timeout = auto-submit their original winning bid unchanged.
   - c. Claimant sees: "[Winner] raised to ₹Y for [player]. Match?" Accept/Decline, 20s timer.
   - d. Timeout = auto-decline (card NOT consumed).
   - e. If claimant clicks Accept but budget insufficient (server-side re-check), force-decline.
   - f. **Whoever gets the player pays the raised/counter price** (never the original lower bid).
   - g. Uninvolved franchises are read-only spectators throughout.

7. **NEW REQUIREMENT (from this session)**: If RTM is claimed but **no one bid** on the player (timer expires with zero bids), **sell directly to the RTM claimant at base price**. Deduct one RTM card. Show the RTM card reveal scene for ~4 seconds, then move on. Do NOT mark the player UNSOLD.

8. **Persistence**: player doc records `isRtmBuy: boolean`, plus the original winner's info + original bid amount.

9. **State must survive reload/reconnect** at any phase. All negotiation state stored in RTDB, never client-only.

10. **Must NOT break any existing flow** (normal sale, bidding, accelerate mode, chat).

### 1.2 Test Mode Setup

For testing, **ALL players in Marquee Set 1** have been replaced with CSK/RCB-linked players only (pairwise set-swap with players from other sets). This way, when two test accounts pick CSK and RCB, every M1 player is RTM-eligible. Current M1 lineup (15 players): Virat Kohli (RCB), Ms Dhoni (CSK), Ravindra Jadeja (CSK), Liam Livingstone (RCB), Devon Conway (CSK), Devdutt Padikkal (RCB), Rahul Tripathi (CSK), Rajat Patidar (RCB), Shivam Dube (CSK), Ravichandaran Ashwin (CSK), Rachin Ravindra (CSK), Phil Salt (RCB), Jitesh Sharma (RCB), Syed Khaleel Ahmed (CSK), Matheesha Pathirana (CSK).

---

## 2. THE UI DESIGN — CRITICAL

The user created a full visual reference at **`public/rtm_card_demo.html`** (1039 lines of standalone HTML). This is NOT optional — the in-app RTM experience MUST faithfully replicate this design. The user was extremely unhappy that the initial implementation used a plain glass-card instead of this demo. Here's exactly what the demo contains:

### 2.1 RTM Card Demo Design Elements

**3D Flip Card** (310×440px desktop, smaller on mobile):
- **Back face**: Dark navy card (`#0a1320` → `#101c2e` → `#080e18`) with:
  - Gold top/bottom bars (`#c9902a` → `#ffe566` gradient)
  - "SEASON 2026" subtitle, "IPL AUCTION" title (Bebas Neue font, gold gradient text)
  - Giant "RTM" hero text (82px, gold gradient: `#ffffff` → `#fff3b0` → `#ffd700` → `#b8860b`, with glow)
  - "AUCTION ARENA" in Cinzel italic font
  - "Right to Match Card" / "Official RTM Privilege" footer
  - Background watermark: 36 faded "RTM" words in a grid pattern
  - 45-degree repeating diagonal line pattern overlay
- **Front face**: Team-colored card with:
  - "RIGHT TO MATCH CARD" header (Bebas Neue, left-aligned)
  - Gold divider line
  - Team logo (120×120px with glow wrap and pulse animation)
  - Team full name (Bebas Neue, 24px)
  - "RTM Card" tag
  - Gold divider
  - Player row: photo (50×50px rounded), name (Barlow Condensed 17px), role
  - **Gold sweep shine** animation (3.2s infinite, diagonal sweep across card)
  - **"RTM EXERCISED" stamp** — slanted -20deg, top-left corner, with stamp-slam animation (scales from 2.6 down to 1.0 with bounce)
  - Team-specific border color and box-shadow glow

**Aurora Rings** (behind the card):
- 3 concentric rings (650px, 900px, 1200px) centered on the card
- Radial gradient using team glow color: `${glow}30 0%, ${hex}15 40%, transparent 70%`
- Pulsing animation (scale 1.0 → 1.08, 3s infinite, staggered delays)

**Particle System** (fills the entire overlay):
- **Orbs**: 4-14px circles, radial gradient with team glow color, float upward (`orb-float` keyframe), spawned every 230ms
- **Streaks**: 1.5px wide, 25-80px tall golden lines, fall downward (`streak-fall` keyframe), spawned every 330ms
- **Sparkles**: Unicode chars (✦✧⋆✴·), team-colored, twinkle animation (`sparkle-twinkle` keyframe), spawned every 140ms
- **Dust Ring**: 24 particles exploding outward from center in a ring pattern, triggered on card flip (at 250ms and 550ms after flip starts)

**Countdown Bar**: 200px wide, 3px tall, gold→orange gradient, counts down from 100% to 0%.

**Team Theming** — each IPL team has specific colors:
```
CSK:  hex=#c9902a, glow=#fbbf24, stampBg=rgba(251,191,36,0.22), stampColor=#fef08a
MI:   hex=#004f91, glow=#38bdf8, stampBg=rgba(56,189,248,0.22), stampColor=#bae6fd
RCB:  hex=#dc2626, glow=#ff4d4d, stampBg=rgba(239,68,68,0.22), stampColor=#fca5a5
KKR:  hex=#3a225d, glow=#c084fc, stampBg=rgba(192,132,252,0.22), stampColor=#e9d5ff
RR:   hex=#254aa5, glow=#f472b6, stampBg=rgba(244,114,182,0.22), stampColor=#fbcfe8
GT:   hex=#0b4d8c, glow=#22d3ee, stampBg=rgba(34,211,238,0.22), stampColor=#cffaff
LSG:  hex=#0057a3, glow=#38bdf8, stampBg=rgba(56,189,248,0.22), stampColor=#bae6fd
DC:   hex=#002c77, glow=#60a5fa, stampBg=rgba(96,165,250,0.22), stampColor=#bfdbfe
PBKS: hex=#d71920, glow=#fb923c, stampBg=rgba(251,146,60,0.22), stampColor=#ffedd5
SRH:  hex=#f26522, glow=#f97316, stampBg=rgba(249,115,22,0.22), stampColor=#ffedd5
```

**Reveal Sequence** (animation timeline):
1. Card starts showing back face
2. Particles start immediately
3. At 420ms: card flips to front (1.1s transition with cubic-bezier(0.22, 1, 0.36, 1))
4. At 420+250ms: first dust ring explosion
5. At 420+550ms: second dust ring explosion + stamp slam animation starts
6. Countdown bar starts filling at 380ms

### 2.2 RTM Floater (franchise row)

A **miniature flip-card** (46×66px) in the franchise's own row, bottom-right positioned. Idle shows the branded card back (same gold-bordered design). Click flips to front face with "Exercise RTM?" prompt, Yes/No buttons. Team-colored tint. Already implemented in `rtm-floater.ts`.

### 2.3 RTM Scene (column 1 takeover)

The full-screen scene replaces column 1 content during the negotiation phases (COUNTER_PENDING, DECISION_PENDING, RESOLVED_MATCHED, RESOLVED_DECLINED). It MUST contain:
- The full 3D flip card with both faces
- Aurora ring backgrounds
- Particle system (orbs, streaks, sparkles, dust ring)
- Gold sweep shine on front face
- Stamp animation
- Team-specific theming
- Player photo, name, role
- Countdown bar + seconds display
- Phase-specific UI below the card:
  - COUNTER_PENDING: price input + submit button (winner only), waiting msg (others)
  - DECISION_PENDING: Match/Decline buttons (claimant only), waiting msg (others)
  - RESOLVED_MATCHED: success message
  - RESOLVED_DECLINED: decline message

### 2.4 Responsive Requirements

Three layouts exist in `space-detail.html`: desktop (`isLaptop`), tablet (`isTablet`), mobile. The RTM scene must work in all three. Card scales down on mobile (220×310px). Aurora rings scale down. All three franchise-row blocks need the floater.

### 2.5 RTM Badges

- On bid-log entries: small amber "RTM" tag next to "SOLD" when `log.isRtm`
- On squad cards (franchise detail modal + post-auction analysis): small amber "RTM" badge when `player.isRtmBuy`

---

## 3. TECHNICAL ARCHITECTURE

### 3.1 Data Flow

- **Firebase RTDB** (`spaces/{spaceId}/biddingState`): all ephemeral state — current bid, timer, and the `rtm` object (nested inside same node for atomic transactions)
- **Cloud Firestore** (`spaces/{spaceId}/players/{playerId}`): durable player records, only written at final resolution
- **Dual-source merge**: `SpaceService.getSpace()` combines Firestore doc with RTDB `biddingState` via `combineLatest`. The `rtm` field is projected from RTDB into the `Space` signal.
- **Host-only security**: only `space.createdBy === user.uid` can do Firestore money-moving writes

### 3.2 RTM State Machine

```
CLAIMED → COUNTER_PENDING → DECISION_PENDING → RESOLVED_MATCHED
                                              → RESOLVED_DECLINED

Special case (no bids): CLAIMED → RESOLVED_MATCHED (direct sale at base price)
```

### 3.3 RTD Schema (nested in `biddingState`)

```ts
rtm: null | {
  phase: 'CLAIMED' | 'COUNTER_PENDING' | 'DECISION_PENDING' | 'RESOLVED_MATCHED' | 'RESOLVED_DECLINED',
  playerId: string,
  claimantUid: string,
  claimantTeamId: string,
  claimantTeamName: string,
  winnerUid: string | null,
  winnerTeamId: string | null,
  winnerName: string | null,
  originalBid: number | null,      // in Lakhs
  counterAmount: number | null,    // in Lakhs
  counterDeadline: number | null,  // epoch ms
  decisionDeadline: number | null, // epoch ms
  declineReason: 'insufficient-budget' | 'rtm-limit-reached' | 'timeout' | 'declined' | null,
}
```

### 3.4 Firestore Model Additions

- `AuctionPlayer`: `previousTeamId?, isRtmBuy?, rtmOriginalBidderUid/Name/TeamId?, rtmOriginalBidAmount?`
- `AuctionParticipant`: `rtmCardsUsed? (default 0), rtmUncappedIndianUsed? (default 0)`
- `BidLog`: `isRtm?: boolean`
- `Space`: `currentBidderTeamId?, rtm?: RtmState | null`

### 3.5 Service Methods (`auction.service.ts`)

**Client-facing (any participant, RTD-only):**
- `checkRtmEligibility(player, participants)` — pure, no I/O
- `declareRtmIntent(spaceId, playerId, claimantUid, claimantTeamId, claimantTeamName)` — RTD transaction
- `submitRtmCounter(spaceId, playerId, amount)` — RTD transaction
- `decideRtm(spaceId, playerId, 'ACCEPT'|'DECLINE')` — RTD transaction

**Host-only:**
- `beginRtmCounterPhase(spaceId, playerId)` — CLAIMED→COUNTER_PENDING
- `autoFillRtmCounterOnTimeout(spaceId, playerId)` — auto-submits original bid
- `autoDeclineRtmOnTimeout(spaceId, playerId)` — auto-declines
- `finalizeRtmSale(spaceId, playerId)` — commits to Firestore, handles budget re-check, fallbacks
- `resolveRtmDirectSale(spaceId, playerId, basePrice)` — no-bid case: writes RESOLVED_MATCHED directly

### 3.6 Component Integration (`space-detail.ts`)

**Computed signals** (after `wasOutbid`/`hasCheckedRejoin`):
- `rtmEligibleParticipant` — participant whose teamId === currentPlayer().previousTeamId
- `myRtmEligibility` — calls checkRtmEligibility
- `canShowRtmFloater` — eligible AND no claim yet AND player IN_PROGRESS
- `rtmDeniedReason` — private "why can't I RTM" text
- `rtmState` — space()?.rtm ?? null
- `rtmScenePlayer` — looks up player from players() by rtm.playerId (survives currentPlayerId being cleared)
- `isRtmWinner`, `isRtmClaimant` — based on user UID matching
- `rtmSceneActive` — !!rtm && rtm.phase !== 'CLAIMED'

**Handler methods:**
- `declareRtm()` — wraps declareRtmIntent + loading signal + toast
- `submitRtmCounterPrice(amount)` — wraps submitRtmCounter
- `decideRtmClaim(decision)` — wraps decideRtm

**Constructor effects:**
- Host-only watcher: watches rtm.phase reaching RESOLVED_*, calls finalizeRtmSale then queueNextPlayer
- Host-only ticking interval: 1s setInterval calling tickRtmTimeouts() for COUNTER_PENDING/DECISION_PENDING

**`triggerAutoClose()` changes:**
- When `currentBidderId` exists AND RTM claimed AND claimant isn't winner → `beginRtmCounterPhase` → return early
- When NO bids AND RTM claimed → `resolveRtmDirectSale` at base price → return early (NEW)

### 3.7 Template (`space-detail.html`)

- **RTM scene**: `@if (rtmSceneActive() && rtmScenePlayer())` inserted BEFORE the closingPlayer/soldOverlay check in all 4 places (desktop col1, tablet col1, mobile no-player arm, mobile active-player arm)
- **RTM floater**: in all 3 franchise-row blocks (desktop, tablet, mobile), `absolute bottom-2 right-2 z-10`
- **RTM badges**: on bid-log "SOLD" entries and squad cards

---

## 4. IMPLEMENTATION STATUS

### DONE (code-complete, builds successfully):

1. **Types** — `auction.model.ts`: RtmState, RtmPhase, RtmDeclineReason, all player/participant field additions
2. **Space model** — `space.model.ts`: rtm field added
3. **Space service** — `space.service.ts`: RTD→Firestore projection includes rtm
4. **Auction service** — `auction.service.ts`: all 9 RTM methods implemented and verified
5. **Space detail component** — `space-detail.ts`: all computed signals, handler methods, effects, interval, triggerAutoClose branches
6. **RTM Floater component** — `rtm-floater.ts`: mini 3D flip-card, team-colored, complete
7. **RTM Scene component** — `rtm-scene.ts`: **REWRITTEN this session** to faithfully port rtm_card_demo.html — includes 3D flip card (back/front faces), aurora rings, full particle system (orbs, streaks, sparkles, dust ring), gold sweep shine, stamp-slam animation, team-specific theming via TEAM_THEME map, countdown bar + seconds, player photo/name/role, phase-specific UI (counter form, decision buttons, result messages). Responsive (mobile breakpoint).
8. **Template** — `space-detail.html`: all RTM scene branches (4), floater placements (3), bid-log badges, squad card badges
9. **Post-auction analysis** — RTM badges on squad cards
10. **Test data** — Marquee Set 1 filled with CSK/RCB-only players
11. **No-bid RTM fix** — `resolveRtmDirectSale` method + triggerAutoClose branch: when RTM claimed but no bids, sells to claimant at base price
12. **angular.json** — component style budget increased to 16kB (from 8kB) to accommodate rtm-scene.ts styles

### POTENTIALLY NEEDS VERIFICATION/FIXING:

1. **`closingPlayer` signal not reset** — when `triggerAutoClose` enters RTM (either counter phase or direct sale) and returns early, `closingPlayer` stays `true`. This prevents `triggerAutoClose` from re-entering (good), but could cause a brief flash of "Processing Bids" spinner between the return and RTDB state propagating. The `rtmSceneActive()` template check is placed BEFORE the closingPlayer check which should mask it, but this hasn't been tested live.

2. **Direct RTM sale (no bids)** — The new `resolveRtmDirectSale` writes RESOLVED_MATCHED with `winnerUid: null`. The `finalizeRtmSale` method handles this correctly (line 1089: `buyerUid = matched ? rtm.claimantUid : rtm.winnerUid` — so buyer is always the claimant when matched). But this path hasn't been tested end-to-end.

3. **The RTM scene component particle system** — spawns DOM elements via `document.createElement` directly into a `#ptcl` div. This works but is not the Angular way. If performance is a concern, could be replaced with a canvas-based approach. The particles auto-clean with `setTimeout`.

4. **Fonts** — The demo uses Google Fonts (Bebas Neue, Barlow Condensed, Cinzel, Rajdhani, Inter). These need to be loaded in the app's `index.html` or `styles.css`. If they're not already loaded, the card text will fall back to system fonts. Check `src/index.html` for the font link tags.

5. **Team logos** — The front face shows `team.logoUrl` (e.g., `assets/images/logos/csk.svg`). Verify these exist in `public/assets/images/logos/`.

6. **End-to-end test scenarios** (none have been done):
   - Normal sale (no RTM) unaffected
   - Full cycle: claim → counter → accept
   - Full cycle: claim → counter → decline
   - Counter timeout (auto-fills original bid)
   - Decision timeout (auto-declines)
   - Budget-insufficient forced decline
   - No-bid RTM (direct sale at base price) — NEW
   - Reload mid-negotiation
   - Mobile layout

---

## 5. KEY FILE LOCATIONS

| File | What | Lines |
|------|------|-------|
| `src/app/models/auction.model.ts` | Types: RtmState, RtmPhase, IPL_TEAMS, player/participant models | ~0-95 |
| `src/app/models/space.model.ts` | Space interface with rtm field | |
| `src/app/core/services/space.service.ts` | getSpace() RTD merge, `rtm` projection | ~120 |
| `src/app/core/services/auction.service.ts` | All RTM service methods | ~755-1210 |
| `src/app/features/space/space-detail.ts` | Main arena component: signals, effects, handlers | ~491-562 (signals), ~985-1030 (effects), ~1400-1445 (triggerAutoClose), ~1863-1910 (handlers) |
| `src/app/features/space/space-detail.html` | Template: 3 responsive layouts, ~2800 lines | RTM scene: ~411, ~947, ~1391, ~1439. Floater: ~927, ~1371, ~1783 |
| `src/app/features/space/rtm-scene.ts` | Full RTM scene component with 3D card, particles, aurora | Entire file |
| `src/app/features/space/rtm-floater.ts` | Mini flip-card floater for franchise row | Entire file |
| `src/app/features/space/post-auction-analysis.html` | Post-auction squad cards with RTM badge | |
| `public/rtm_card_demo.html` | Original visual reference — 1039 lines | Styles: 10-577, Teams data: 770-805, Particles: 878-952 |
| `public/data/players.json` | 626 players, 225 with previousTeamId, M1 = CSK/RCB only | |
| `angular.json` | Build config, component style budget 16kB | ~48-59 |

---

## 6. CONSTANTS

```ts
RTM_MAX_CARDS = 5              // per franchise for the whole auction
RTM_MAX_UNCAPPED_INDIAN = 2    // of the 5, max for uncapped Indian players
RTM_COUNTER_WINDOW_MS = 20000  // 20 seconds for winner to name price
RTM_DECISION_WINDOW_MS = 20000 // 20 seconds for claimant to accept/decline
```

---

## 7. WHAT THE USER EXPLICITLY COMPLAINED ABOUT

1. **"WHERE IS OUR RTM-DEMO HTML?"** — The initial rtm-scene.ts was a plain glass-card with basic text and no visual flair. The user designed the rtm_card_demo.html specifically as THE reference for the in-app experience. It MUST be the full 3D flip card with aurora, particles, stamp, glow — not a simplified version.

2. **"Player going UNSOLD after RTM claim"** — When RTM was claimed but no one bid on the player, the code fell through to UNSOLD. The user expects the claimant to get the player at base price. This has been fixed with `resolveRtmDirectSale`.

3. **Responsive** — Must work on desktop, tablet, AND mobile. The user explicitly asked for mobile adaptation after desktop was done.

4. **"IN THE 1ST DIV FULLY OCCUPIED"** — The RTM scene must take over the ENTIRE column 1 area (where the player card normally shows), not appear as a small widget somewhere else.
