# Right to Match (RTM) Feature — Full Spec + Implementation State

Project: `/Users/mahudesh/Code Vibe/collab-platform` (Angular 20 + Firebase — "Auction Arena", an IPL fantasy auction app, PRODUCTION, real users). Paste this whole file into a new Claude session to resume work with full context — no prior conversation needed.

## Product requirements (confirmed with the user, all clarifying rounds settled)

1. **Eligibility is player-specific, not "any team."** Each player in `public/data/players.json` may have a `previousTeamId` field (225/626 players have one — their real-life previous IPL franchise). **Only** the franchise matching that ID is ever eligible to RTM that player. If no participant in the room has claimed that franchise, RTM is simply unavailable for that player (silently — nobody to show it to).

2. **5 RTM cards per franchise for the whole auction**, with a sub-limit: **at most 2 of those 5** can be spent on players where `cappedStatus === 'Uncapped' AND nationality === 'India'`. The remaining slots (capped Indian, overseas, associate) share the rest of the 5 with no further sub-cap. Confirmed exact condition: `cappedStatus === 'Uncapped' && nationality === 'India'`.

3. **Cards are consumed ONLY on a successful match.** If the RTM franchise later declines (or auto-declines) the raised price, the card is NOT spent and remains available for a future player.

4. **Timing/UX of the "Exercise RTM?" prompt:** the eligible franchise can invoke it via a **floating button** at any point while the player is on the block — from when bidding starts until the player is marked SOLD. It's positioned bottom-right of that franchise's own row in the Franchises panel (3rd column), and should visually reuse the flip-card design in `public/rtm_card_demo.html` (shine + auto-flip), asking "Exercise RTM?" If they never invoke it before the player sells normally, the window closes for that player — no re-asking.

5. **If the eligible franchise is not shown the option** (cards exhausted, or the uncapped-Indian sub-cap reached), they should be told why **privately** — a banner only they see, not broadcast to the room.

6. **The actual negotiation sequence**, once bidding closes with someone else as the winner (if the RTM franchise happens to be the natural winner anyway, RTM is moot — completely normal sale, no card consumed):
   - a. The natural winning bidder is shown: "Player sold to you for ₹Xcr — [claimant] wants to match. Enter your final price." Numeric input, 20s timer, client validation (amount ≥ their original winning bid, ≤ their own remaining budget).
   - b. **Timeout behavior (confirmed):** if they don't submit within 20s, auto-submit their **original winning bid unchanged** (no raise).
   - c. The claimant then sees: "Winner raised to ₹Ycr for [player]. Match?" Accept/Reject, 20s timer.
   - d. **Timeout behavior (confirmed):** no response within 20s = treated as an automatic **decline** (card NOT consumed).
   - e. If the claimant clicks Accept but their remaining budget is actually insufficient (server-side re-check), force-decline automatically with a reason, ideally conveyed to all users (see "Known scope cut" below).
   - f. **Whoever ends up with the player pays the raised/counter price** — never the original lower bid (confirmed: this is the real IPL deterrent rule). This applies whether the claimant matches or declines.
   - g. All other (uninvolved) franchises are pure spectators throughout — read-only status ("Waiting for [team] to name a price…" etc.), shown via the same RTM card visual in place of the normal bidding podium (column 1) until resolution.

7. **Persistence on final sale:** the player's sparse Firestore doc must record `isRtmBuy: boolean` plus the original winning bidder's info + original bid amount (for bid-log/history and a small "RTM" badge on squad listing cards).

8. **CRITICAL — state must survive reload/reconnect for ANY user** at any point in the flow (claimed-but-unresolved, counter-pending, decision-pending). Must be stored server-side, never client-only signals.

9. **Cost-optimization is paramount** (Firestore free tier). Minimize Firestore writes; prefer RTD (already realtime, already free) for all ephemeral negotiation state, Firestore writes only at final resolution — mirroring how normal bidding already works.

10. **Must not break the existing normal (non-RTM) sale flow in any way.** That path must behave byte-for-byte identically when no RTM is involved (~401/626 players have no `previousTeamId`, or their franchise isn't claimed in this room, or RTM is already exhausted/sub-capped for them).

## Validated technical design

### RTD schema — nested inside the EXISTING `spaces/{spaceId}/biddingState` node

Reusing this node (rather than a sibling path) is deliberate: `declareRtmIntent`'s RTD transaction needs to atomically check "player still active AND no rtm claim exists yet" in one indivisible operation — only possible if both live under one transactable path.

```ts
biddingState: {
  ...existing fields unchanged (currentPlayerId, currentBid, currentBidderId, currentBidderTeamId,
                                 biddingEndTime, currentBidTimer, recentBids[])...,
  rtm: null | {
    phase: 'CLAIMED' | 'COUNTER_PENDING' | 'DECISION_PENDING' | 'RESOLVED_MATCHED' | 'RESOLVED_DECLINED',
    playerId: string,
    claimantUid: string,
    claimantTeamId: string,
    claimantTeamName: string,
    winnerUid: string | null,
    winnerTeamId: string | null,
    winnerName: string | null,
    originalBid: number | null,
    counterAmount: number | null,
    counterDeadline: number | null,   // epoch ms
    decisionDeadline: number | null,  // epoch ms
    declineReason: 'insufficient-budget' | 'rtm-limit-reached' | 'timeout' | 'declined' | null,
  }
}
```

`startPlayerAuction`'s existing `rtdSet` (full node overwrite) simply omits `rtm` from the new object — since `rtdSet` fully replaces the node, this is sufficient to clear any stale RTM state from the previous player. No explicit `rtm: null` needed (confirmed: RTD `set()` semantics make omission == deletion).

### Firestore model additions

- `AuctionPlayer`: `previousTeamId?: string | null`, `isRtmBuy?: boolean`, `rtmOriginalBidderUid/Name/TeamId?`, `rtmOriginalBidAmount?: number | null`.
- `AuctionParticipant`: `rtmCardsUsed?: number` (default 0), `rtmUncappedIndianUsed?: number` (default 0).
- `BidLog`: `isRtm?: boolean` (for log-entry styling, mirrors existing `isSold`/`isUnsold`).
- `Space`: `currentBidderTeamId?: string | null` (was already written at runtime by `SpaceService.getSpace()`'s RTD projection but missing from the TS interface — pre-existing gap, fixed in passing), `rtm?: RtmState | null`.
- New `RtmState`/`RtmPhase`/`RtmDeclineReason` types in `auction.model.ts`.

### Service methods — split by WHO calls them (security model already proven by existing code)

`placeBid` proves any authenticated participant can freely rewrite `biddingState` via an RTD transaction. `closeAuctionStatus` proves only the HOST (`createdBy === user.uid`, else throws) may commit Firestore money-moving writes (even to OTHER users' docs). The RTM design extends both patterns exactly:

**Client-facing "intent" methods (any participant, RTD-only, no Firestore writes):**
- `checkRtmEligibility(player, participants)` — pure, no I/O. Used both client-side (render the floater) and server-side (re-validate before committing money).
- `declareRtmIntent(spaceId, playerId, claimantUid, claimantTeamId, claimantTeamName)` — RTD transaction, aborts unless `currentPlayerId` matches and no `rtm` claim exists yet. Sets `phase: 'CLAIMED'`.
- `submitRtmCounter(spaceId, playerId, amount)` — RTD transaction, aborts unless `phase==='COUNTER_PENDING'` and caller `uid===rtm.winnerUid`. Validates `amount >= originalBid` server-side too. Sets `phase:'DECISION_PENDING'`, `decisionDeadline`.
- `decideRtm(spaceId, playerId, 'ACCEPT'|'DECLINE')` — RTD transaction, aborts unless `phase==='DECISION_PENDING'` and caller `uid===rtm.claimantUid`. Sets `phase: RESOLVED_MATCHED|RESOLVED_DECLINED`.

**Host-only methods (mirror `closeAuctionStatus`'s exact security check; `closeAuctionStatus` itself is left 100% untouched — normal sales are byte-for-byte unaffected):**
- `beginRtmCounterPhase(spaceId, playerId): Promise<boolean>` — called from `triggerAutoClose` INSTEAD of `closeAuctionStatus('SOLD')` when RTM was claimed and claimant ≠ natural winner. Re-validates eligibility server-side (previousTeamId via cached static player list, cards/sub-cap via a fresh participant read) before committing to `COUNTER_PENDING`. Returns `false` (and clears the stale claim) if invalid — caller falls through to a normal sale.
- `autoFillRtmCounterOnTimeout(spaceId, playerId)` / `autoDeclineRtmOnTimeout(spaceId, playerId)` — host-driven timeout advancers, called from a small ticking interval (see below).
- `finalizeRtmSale(spaceId, playerId)` — commits the ACTUAL Firestore sale once `phase` is `RESOLVED_MATCHED`/`RESOLVED_DECLINED`. Re-checks the claimant's budget/cards one more time (server-side safety net); if that fails, silently downgrades to selling to the original winner at the same raised price instead of throwing. Falls back to `closeAuctionStatus(..., 'UNSOLD')` if the buyer's participant doc is missing (banned/left mid-negotiation) or budget still insufficient — avoids a stuck auction. Deliberately does **not** clear `biddingState.rtm` itself (leaves the resolved phase+reason visible for the same few seconds the normal SOLD overlay is shown) — it's cleared for free by the next `startPlayerAuction`'s full overwrite.

### `space-detail.ts` integration

- `triggerAutoClose()` (host-only, fires when the local bid timer hits 0): before calling `closeAuctionStatus('SOLD')`, checks `space().rtm`. If `phase==='CLAIMED'` and the claimant isn't the natural winner, calls `beginRtmCounterPhase` instead and returns early (does NOT call `queueNextPlayer` — a separate host-only watcher effect does that once the negotiation resolves). If the claim was invalid server-side, falls through to the normal path unchanged.
- **New host-only watcher effect** (not yet implemented): watches `space()?.rtm?.phase` reaching `RESOLVED_MATCHED`/`RESOLVED_DECLINED` while `space()?.currentPlayerId === rtm.playerId` (i.e. not yet finalized) → calls `finalizeRtmSale` then `queueNextPlayer(cp)`. Needs a re-entrancy guard (e.g. a local `let rtmFinalizing = false` flag) since effects can re-fire.
- **New host-only ticking interval** (not yet implemented): while `isOwner()` and `rtm?.phase` is `COUNTER_PENDING`/`DECISION_PENDING`, every ~1s check `Date.now()` against `counterDeadline`/`decisionDeadline` and call the matching auto-advance method. Deliberately kept SEPARATE from the existing `startLocalTimer`/`tick()` bidding-timer mechanism (touching that risks a subtle regression — the existing timer effect re-arms on every `biddingState` write, and while the existing `closingPlayer()` guard already prevents re-entrant `triggerAutoClose()` calls during RTM negotiation, it's safer not to intertwine the two timer systems).
- **New computed signals** (not yet implemented), all pure client-side derivations from already-loaded `participants()`/`currentPlayer()`/`user()` — no new reads:
  - `rtmEligibleParticipant()` — the participant (if any) whose `teamId === currentPlayer()?.previousTeamId`.
  - `myRtmEligibility()` — `{eligible, reason}` via `auctionService.checkRtmEligibility(cp, [myParticipant()])`, only meaningful if `myParticipant().teamId === cp.previousTeamId`.
  - `canShowRtmFloater()` — eligible AND `space().rtm` is falsy (not yet claimed for this player) AND player is `IN_PROGRESS`.
  - `rtmDeniedReason()` — mirrors the existing `getLimitErrorText()` pattern (see `space-detail.ts:1710-1734`), for the private "why not" banner.
  - `rtmState()`, `isRtmWinner()`, `isRtmClaimant()` — thin wrappers around `space()?.rtm`.
  - `rtmSceneActive()` — `!!rtm && rtm.phase !== 'CLAIMED'` — i.e. the full-screen scene only takes over column 1 once the negotiation actually starts (COUNTER_PENDING onward), NOT during the plain `CLAIMED` phase (normal bidding UI keeps showing while a claim is pending, per requirement #4/#6).
- **New handler methods** (not yet implemented): `declareRtm()`, `submitRtmCounter(amount)`, `decideRtm(decision)` — thin wrappers calling the corresponding `AuctionService` methods with loading signals + toast error handling, following the exact pattern of existing `bid()`/`selectTeam()`.
- **`ngOnDestroy`**: must clear the new ticking interval (not yet added).

### Template (`space-detail.html`) integration — NOT YET STARTED

- **Franchise row floater** (desktop `~line 860`, tablet `~1288`, mobile `~1661` — three near-identical duplicated blocks): add a small RTM button, always-visible (not hover-gated like the existing Ban button, since it's participant-owned not host-owned), inside the existing `relative ... group` row wrapper, `absolute bottom-2.5 right-2.5`, gated on `canShowRtmFloater()` for that specific row's participant. Also render `rtmDeniedReason()` privately when applicable.
- **RTM scene** — a new full-screen `@if (rtmSceneActive())` branch, checked BEFORE/alongside the existing `@if (closingPlayer() || soldOverlay()...)` guard in column 1 (desktop `~line 411`, tablet `~919`, mobile `~1336`) — otherwise the generic "Processing Bids" spinner would show for the entire 20+20s negotiation instead of the RTM UI (this was flagged as a real bug risk during design review).
- **Squad/history badges**: `isRtmBuy` → small "RTM" badge on squad cards (franchise modal in `space-detail.html`, and `post-auction-analysis.html` squad cards) and on bid-log entries (`isRtm` flag).

### New components — NOT YET CREATED

Plan: two new standalone components, adapting `public/rtm_card_demo.html`'s CSS (already read in full — 3D flip card, team-themed glow/hex/stamp colors, gold-sweep shine animation, particle system, stamp-slam animation):
1. `RtmFloaterComponent` — compact, in the franchise row. A lightweight adaptation (front-face card styling + gold-sweep shine + a pulsing "Exercise RTM?" stamp badge) — NOT the full particle system (impractical at that size).
2. `RtmSceneComponent` — the full-screen takeover, reusing the demo's flip/aurora/particle system nearly verbatim, parameterized by claimant team + player + phase, with role-gated overlays: counter-input form (shown only to `winnerUid`), accept/reject buttons (shown only to `claimantUid`), and a read-only spectator caption for everyone else.

### Known scope cut (flagged to the user, not yet resolved/confirmed)

Requirement 6e asks that a forced auto-decline (claimant clicked Accept but didn't actually have enough budget) be "broadcast to all users... so spectators understand what happened." The current design surfaces the correct FINAL outcome to everyone via the existing SOLD-overlay mechanism (which reads the player doc's real `soldToTeamName`/`soldPrice`, so the *result* is always correct) and leaves `rtm.declineReason` set in RTD for the RTM scene component to optionally display during the same few-second window before the next player clears it — but no dedicated "here's why it was forced" toast/banner has been built. This is a minor polish item, not a correctness gap.

## Files touched so far (DONE)

1. `src/app/models/auction.model.ts` — added `previousTeamId`, `isRtmBuy` + related fields on `AuctionPlayer`; `rtmCardsUsed`/`rtmUncappedIndianUsed` on `AuctionParticipant`; `isRtm` on `BidLog`; new `RtmPhase`/`RtmDeclineReason`/`RtmState` types. **DONE.**
2. `src/app/models/space.model.ts` — added `currentBidderTeamId?: string | null` and `rtm?: RtmState | null` to `Space`, imports `RtmState`. **DONE.**
3. `src/app/core/services/space.service.ts` — `getSpace()`'s RTD projection now also copies `rtm: biddingState.rtm ?? null`. **DONE.**
4. `src/app/core/services/auction.service.ts` — added `update as rtdUpdate` import, `RtmState` type import, and all seven RTM methods (`checkRtmEligibility`, `declareRtmIntent`, `beginRtmCounterPhase`, `submitRtmCounter`, `decideRtm`, `autoFillRtmCounterOnTimeout`, `autoDeclineRtmOnTimeout`, `finalizeRtmSale`) inserted right after `closeAuctionStatus`, before the `ACCELERATE AUCTION MODE` section. **DONE and sanity-checked** in a follow-up session — read end-to-end against `closeAuctionStatus`/`startPlayerAuction`/`placeBid` for consistency, all imports verified present and correctly used, no issues found.
5. `src/app/features/space/space-detail.ts` — **DONE, all of it:**
   - `triggerAutoClose()` branches into `beginRtmCounterPhase` when a claim is pending and the claimant isn't the natural winner.
   - New computed signals: `rtmEligibleParticipant`, `myRtmEligibility`, `canShowRtmFloater`, `rtmDeniedReason`, `rtmState`, `rtmScenePlayer` (see note below), `isRtmWinner`, `isRtmClaimant`, `rtmSceneActive`.
   - New handler methods: `declareRtm()`, `submitRtmCounterPrice(amount)`, `decideRtmClaim(decision)`, each with a loading signal (`claimingRtm`, `submittingRtmCounter`, `decidingRtm`) and toast error handling, following the exact pattern of `selectTeam`/`bid`.
   - Host-only watcher effect: fires `finalizeRtmSale` + `queueNextPlayer` once `rtm.phase` reaches `RESOLVED_MATCHED`/`RESOLVED_DECLINED`, guarded by a `rtmFinalizing` flag against effect re-entrancy.
   - Host-only ticking interval (`rtmTickInterval`, 1s) calling `autoFillRtmCounterOnTimeout`/`autoDeclineRtmOnTimeout` past their deadlines — kept fully separate from `startLocalTimer`/`tick()` as designed.
   - `ngOnDestroy` clears `rtmTickInterval`.
   - **One design correction made here**: `finalizeRtmSale` clears Firestore's `currentPlayerId` the moment it commits, but deliberately leaves RTD's `rtm` in its resolved phase for a few seconds afterwards (by design, so the outcome stays visible). That means `currentPlayer()` goes `null` while `rtmSceneActive()` is still `true` — passing `currentPlayer()!` into the scene component would have been a null-deref crash right at the moment a match/decline resolves. Added `rtmScenePlayer` computed instead, which looks the player up from the full `players()` list by `rtm.playerId` (always present, independent of "currently on the block" status) — this is what the scene component actually receives.
6. `src/app/features/space/rtm-floater.ts` — **NEW, DONE.** Standalone `RtmFloaterComponent`: compact always-visible pill button with a CSS shine-sweep animation, opens a small inline confirm popover (mirrors the existing chat reaction-popover UX) instead of a full modal, dismissed via a `document:click` HostListener. Inputs: `playerName`, `loading`. Output: `exercise`.
7. `src/app/features/space/rtm-scene.ts` — **NEW, DONE.** Standalone `RtmSceneComponent`: full-screen column-1 takeover, `@switch` on `rtm().phase` (COUNTER_PENDING / DECISION_PENDING / RESOLVED_MATCHED / RESOLVED_DECLINED), role-gated (counter-price form only for `isWinner`, accept/decline only for `isClaimant`, read-only caption otherwise), team-color aurora background, self-contained countdown timer (own `setInterval`, cleaned up in `ngOnDestroy`), client-side counter-price validation (`>= originalBid`, `<= myBudget`). Inputs: `rtm`, `player`, `isWinner`, `isClaimant`, `myBudget`, `submittingCounter`, `deciding`. Outputs: `submitCounter`, `decide`.
8. `src/app/features/space/space-detail.html` — **DONE, all 3 responsive layouts (desktop/laptop, tablet, mobile):**
   - RTM scene branch inserted as the *first* condition ahead of the existing `closingPlayer()/soldOverlay()/setCompletionOverlay()` loader guard in all 3 layouts, so the negotiation UI shows instead of a generic spinner. The mobile layout needed a **4th insertion point** beyond the 3 originally anticipated: its "has an active current player" branch is a separate `@else` arm (guarded by `!currentPlayer()` upstream) from its "no active player" branch, and `rtmSceneActive()` can be true in *either* state (see point 5's note) — so both mobile arms now check for it independently.
   - RTM floater / private denied-reason banner added to all 3 franchise-row markups (desktop, tablet, mobile), `absolute bottom-2/bottom-2.5 right-2/right-2.5`, gated on `p.uid === myParticipant()?.uid`.
   - RTM badges added: amber "RTM" tag next to the "SOLD" tag on bid-log entries (all 3 layouts, `log.isRtm`), and a small corner "RTM" badge on squad cards in the Franchise Detail Modal (`player.isRtmBuy`).
9. `src/app/features/space/post-auction-analysis.html` — RTM badge added to squad cards there too (`player.isRtmBuy`), mirroring the Franchise Detail Modal treatment.
10. **Build verified**: `npx ng build --configuration development` compiles clean with these changes (no template type errors, no missing imports) — confirms the new components and all template wiring type-check correctly. This is static verification only, not a runtime/manual test (see "still needed" below).
11. **Test-data aid** (explicitly requested for manual testing, not a production change): reordered `public/data/players.json` so Marquee Set 1 lists Virat Kohli (RCB), MS Dhoni (CSK), and Ravindra Jadeja (CSK) first. Note: `pickNextPlayer()` in `space-detail.ts` still picks *randomly* within the active set (unchanged, as required) — reordering only affects list display order, not draw odds. 3 of M1's 15 players are CSK/RCB-linked, which gives a reasonable chance of drawing an RTM-eligible player within the first few picks when testing with two accounts on CSK and RCB.

## NOT yet done (pick up here)

1. **Manual end-to-end testing** — this is the only remaining item. Everything above is code-complete and compiles, but has not been exercised at runtime against live Firebase. Needed, across at least two browser sessions/tabs (one on CSK, one on RCB, per the test-data note above):
   - Normal sale (no RTM) is completely unaffected — sanity check first, since this must remain byte-for-byte identical.
   - Full RTM cycle: claim → counter → accept.
   - Full RTM cycle: claim → counter → decline.
   - Counter-window timeout (auto-fills original bid, moves to decision).
   - Decision-window timeout (auto-declines, card not spent).
   - Insufficient-budget forced-decline path (claimant accepts but re-check fails server-side).
   - Reload/reconnect mid-negotiation for both the winner and the claimant, at each phase — confirms requirement #8 (state survives in RTD, not client-only).
   - Mobile layout specifically: confirm both new `rtmSceneActive()` branches (the "player still active" arm and the "just resolved, currentPlayerId cleared" arm) both render correctly and don't flash the wrong overlay.

## Key existing code anchors (for a fresh session to re-locate quickly)

- `src/app/core/services/auction.service.ts:435` — `closeAuctionStatus` (untouched, still the normal-sale path).
- `src/app/core/services/auction.service.ts:384` — `startPlayerAuction` (the full RTD overwrite that naturally clears stale `rtm`).
- `src/app/core/services/auction.service.ts:788-1185` — the full RTM method block (`checkRtmEligibility` through `finalizeRtmSale`).
- `src/app/features/space/space-detail.ts:1400` — `triggerAutoClose` (RTM-aware).
- `src/app/features/space/space-detail.ts:1332` — `queueNextPlayer` (unchanged; RTM path calls it directly instead of via the auto-close chain).
- `src/app/features/space/space-detail.ts:742` — the SOLD/UNSOLD overlay effect (watches `players()`, unaffected by RTM — it'll fire correctly once `finalizeRtmSale` flips the player doc to SOLD).
- `src/app/features/space/space-detail.ts` — RTM signals/handlers/effects/interval live in two places: right after `wasOutbid`/`hasCheckedRejoin` (signals + `rtmScenePlayer`), and at the end of the constructor (the two new effects), plus `tickRtmTimeouts` and the handler methods near `selectTeam`/`hasLimitError`.
- `src/app/features/space/rtm-floater.ts`, `src/app/features/space/rtm-scene.ts` — the two new standalone components.
- `src/app/features/space/space-detail.html` — search for `app-rtm-scene` (4 occurrences: desktop, tablet, mobile "no player" arm, mobile "active player" arm) and `app-rtm-floater` (3 occurrences, one per responsive franchise-row layout).
- `public/rtm_card_demo.html` — the original visual reference. The shipped components take inspiration from it (gold shine, aurora glow, team theming) but are a scaled-down Tailwind/CSS adaptation, not a verbatim port — the full particle system and 3D flip mechanics were not replicated in the interest of a maintainable, testable first pass. Worth a polish revisit later if the team wants closer visual fidelity.
