# Accelerate Auction Mode — Implementation Report

**Status:** Proposal / design — not yet implemented
**Author:** prepared for Mahudesh
**Date:** 2026-06-27

---

## 1. The problem

A room has 630 players. Three managers have what they need by player ~300, but the
remaining unsold + upcoming players (300+) still have to crawl through the block one
by one. We can't make people sit through 300 more auctions.

**Goal:** Let the **host** trigger an "Accelerate Set". Every participant ticks the
players they still want, submits, and the auction restarts with *only the combined,
deduplicated set of wanted players* — then concludes.

The hard requirement from you: **do this in the most Firestore/RTD-cheap way possible,
on the free plan, without rewriting the core auction loop.**

---

## 2. The core insight (this is the whole optimization)

Your auction already runs entirely off one concept: **a player is "UNBIDDEN" if it has
no Firestore doc.** The picker (`queueNextPlayer`, `startNextPlayer`, `upcomingPlayers`)
never enumerates the skipped players — it just filters `status === 'UNBIDDEN'` over the
already-cached merged list.

So to "cancel all upcoming players and keep only the selected ones," the naive approach
would be to **write a doc for every skipped player** (≈280 writes) to mark them gone.
That bloats your sparse collection and burns your free-tier write budget for nothing.

> **Instead: we add a single allowlist field to the space doc.**
>
> `space.acceleratedPlayerIds: string[]`
>
> The picker, when in accelerate mode, intersects the existing UNBIDDEN set with this
> allowlist. **One write replaces hundreds.** Zero new reads to build the selection
> list (it comes from the already-cached `players()` signal). The sold/unsold/bid logic
> is untouched.

This is the entire trick. Everything below is plumbing around it.

---

## 3. What changes vs. what stays

### Stays 100% untouched
- `placeBid` (RTD transaction) — bidding logic unchanged
- `closeAuctionStatus` (SOLD / UNSOLD) — unchanged
- `startPlayerAuction` — unchanged
- Budget / squad / overseas limit enforcement — unchanged
- The static JSON + sparse Firestore merge in `watchPlayers` — unchanged
- IndexedDB / CDN caching — unchanged (we add no new fetches)

### Changes (surgical)
1. **Space doc** gains a few fields (one extra realtime field set — already streaming).
2. **One new subcollection** `acceleratePicks` (one write per participant, host reads once).
3. **The candidate-pool filter** — ~3 lines in the next-player picker to intersect with
   the allowlist. This is the *only* touch to auction logic, and it's a filter, not a
   rewrite.
4. **New UI**: a selection modal (built from cached data), a host "submissions" panel,
   and a "starting" reveal modal.

---

## 4. Data model additions

### 4.1 Space document (new fields)

```ts
interface Space {
  // ...existing...
  auctionStatus: 'WAITING' | 'LIVE' | 'PAUSED' | 'CONCLUDED'; // PAUSED now actively used

  // --- Accelerate mode ---
  acceleratePhase?: 'PENDING' | 'SELECTING' | 'ACTIVE'; // undefined = normal auction
  acceleratedPlayerIds?: string[];                       // the allowlist (set on Finish)
}
```

Phase meanings:
- `PENDING` — host clicked Accelerate while a player was on the block; we're letting the
  current player finish before pausing.
- `SELECTING` — auction paused; everyone is ticking players and submitting.
- `ACTIVE` — accelerated set is running; picker is constrained to the allowlist.
- `undefined` — normal auction.

> All of these ride on the **space doc you're already streaming** via `getSpace()`.
> No new realtime listener for phase coordination = no added cost.

### 4.2 Picks live in RTD: `spaces/{spaceId}/acceleratePicks/{uid}`

**Decision: picks are stored in the Realtime Database, not Firestore.** Reasons:
- You already run your hottest path (live bidding) on RTD — same pattern, no new concept.
- RTD reads/writes do **not** count against Firestore quotas.
- Picks are transient: they only matter during SELECTING, then get deleted.

```ts
interface AcceleratePick {
  uid: string;
  displayName: string;   // for the host's submission panel
  playerIds: string[];   // this participant's ticked players
  count: number;         // playerIds.length, for quick display
}
```

- **Each manager writes their OWN node** (`.../acceleratePicks/{uid}`) → safe parallel
  writes, nobody clobbers anybody.
- **Clicking/unclicking costs nothing** — selection is a local Angular signal in the
  browser. The only write happens on **Submit**, and one Submit = one RTD write no matter
  whether 1 or 40 players are ticked (they go in a single array).
- **Host watches** the parent node live (`onValue`) for the "3/5 submitted" panel — free.
- **At Finish**, host reads the node once, unions + dedupes → writes the single
  `acceleratedPlayerIds[]` to the **Firestore** space doc (that array must live in
  Firestore because the picker reads it from the space stream). Then the RTD picks node is
  deleted — instant cleanup, zero Firestore deletes.

> Net effect: **all transient pick traffic stays off Firestore entirely.** The only
> Firestore write that happens is the final allowlist on the space doc.

### 4.3 State retention on leave/rejoin (explicit requirement)

Because the user may navigate away mid-selection and come back, every piece of accelerate
state is restored automatically:

| State | Where it lives | How it restores on rejoin |
|---|---|---|
| Which phase we're in (SELECTING etc.) | `space.acceleratePhase` | Already streamed via `getSpace()` → modal reappears on its own |
| The final allowlist | `space.acceleratedPlayerIds` | Streamed → picker keeps working |
| **This user's own ticked players** | RTD `acceleratePicks/{uid}` | A hydration effect reads the node once when SELECTING is entered and refills the local checkbox state + "submitted ✓" flag |
| Everyone's submission status (host panel) | RTD `acceleratePicks` | Live `onValue` stream |

So a participant who closes the tab and returns sees the selection modal again, with their
previous ticks already checked and their submitted state intact — matching how the existing
rejoin flow restores roster/budget.

---

## 5. State machine & flow

```
            ┌──────────────────────────────── normal loop ───────────────────────────────┐
            │  LIVE → (timer ends) → triggerAutoClose → closeAuctionStatus → queueNextPlayer │
            └───────────────────────────────────────────────────────────────────────────────┘
                                          │
                       Host clicks "Accelerate Set" (confirm modal)
                                          │
                         ┌────────────────┴─────────────────┐
                player on block?                       no player on block
                         │                                  │
              acceleratePhase = 'PENDING'        acceleratePhase = 'SELECTING'
              (finish current player first)      auctionStatus  = 'PAUSED'
                         │                                  │
        current player closes (SOLD/UNSOLD)                │
        queueNextPlayer sees PENDING →                     │
        switch to SELECTING instead of                     │
        starting next player                               │
                         └────────────────┬───────────────┘
                                           ▼
                          ┌──────────── SELECTING ────────────┐
                          │ Everyone (incl. host) sees the      │
                          │ selection modal: UNSOLD + upcoming  │
                          │ UNBIDDEN, one scrollable list.      │
                          │ Tick → Submit → writes pick doc.    │
                          │ Host panel shows who has submitted. │
                          └──────────────┬─────────────────────┘
                                         │ Host clicks "Finish & Start"
                                         ▼  (loader shown)
                    1. Read all pick docs, union + dedup playerIds
                    2. Batch-delete Firestore docs of any SELECTED-UNSOLD players
                       (reverts them to UNBIDDEN via the sparse model)
                    3. space.update({ acceleratedPlayerIds, acceleratePhase:'ACTIVE',
                                      auctionStatus:'LIVE' })
                    4. Clear the acceleratePicks subcollection (optional cleanup)
                                         ▼
                    Everyone sees "Accelerated Set is starting" reveal modal
                                         ▼
                    Host starts next player → normal loop resumes,
                    picker constrained to allowlist
                                         ▼
                    Allowlist exhausted → existing endAuction() → CONCLUDED
```

### Why "finish the ongoing bid first" is easy
`queueNextPlayer` is already the single chokepoint that runs after every SOLD/UNSOLD.
We add one branch at its top:

```ts
private queueNextPlayer(cp: AuctionPlayer): void {
  // NEW: if accelerate was requested mid-player, enter selection instead of next player
  if (this.space()?.acceleratePhase === 'PENDING') {
    this.auctionService.enterAccelerateSelection(this.spaceId); // sets PAUSED + SELECTING
    this.closingPlayer.set(false);
    return;
  }
  // ...existing logic unchanged...
}
```

If no player is on the block when the host clicks, we skip `PENDING` and go straight to
`SELECTING`.

---

## 6. The one auction-logic touch: constraining the pool

Three spots filter UNBIDDEN players. Each gets the same intersection. Centralize it:

```ts
/** Players still eligible to be auctioned, honoring accelerate allowlist. */
private eligibleUnbidden(): AuctionPlayer[] {
  const list = (this.players() || []).filter(p => p.status === 'UNBIDDEN');
  const s = this.space();
  if (s?.acceleratePhase === 'ACTIVE' && s.acceleratedPlayerIds?.length) {
    const allow = new Set(s.acceleratedPlayerIds);
    return list.filter(p => allow.has(p.id));
  }
  return list;
}
```

Then:
- `queueNextPlayer` picks from `eligibleUnbidden()` instead of re-filtering inline.
- `startNextPlayer` (manual) uses `eligibleUnbidden()`.
- `upcomingPlayers` computed intersects with the allowlist when `ACTIVE`.

**Set grouping during accelerate:** the accelerated pool is meant to be *one* "Accelerated
Set". Simplest behavior that doesn't disturb `compareSets`: when `ACTIVE`, the picker
ignores set grouping and picks **randomly across the whole eligible pool**, and we
**suppress the per-set completion overlay** (the `isSetFinished` branch) so it reads as a
single continuous set with one final conclusion. That's a conditional, not a rewrite of
the set system — original `set` values stay intact in the data.

---

## 7. New service methods (auction.service.ts)

```ts
/** Host: request accelerate. If a player is live, mark PENDING; else go to SELECTING. */
async requestAccelerate(spaceId: string): Promise<void> {
  const spaceRef = doc(this.firestore, 'spaces', spaceId);
  await runTransaction(this.firestore, async (tx) => {
    const snap = await tx.get(spaceRef);
    const data = snap.data()!;
    if (data['createdBy'] !== this.auth.currentUser()?.uid)
      throw new Error('Only the host can accelerate.');
    const hasLivePlayer = !!data['currentPlayerId'];
    tx.update(spaceRef, {
      acceleratePhase: hasLivePlayer ? 'PENDING' : 'SELECTING',
      auctionStatus: hasLivePlayer ? data['auctionStatus'] : 'PAUSED',
    });
  });
}

/** Called from queueNextPlayer when PENDING resolves. */
async enterAccelerateSelection(spaceId: string): Promise<void> {
  const spaceRef = doc(this.firestore, 'spaces', spaceId);
  await updateDoc(spaceRef, { acceleratePhase: 'SELECTING', auctionStatus: 'PAUSED' });
}

/** Participant: submit (or re-submit) their wanted players. */
async submitAcceleratePicks(spaceId: string, playerIds: string[]): Promise<void> {
  const u = this.auth.currentUser();
  if (!u) throw new Error('Not signed in');
  const ref = doc(this.firestore, `spaces/${spaceId}/acceleratePicks`, u.uid);
  await setDoc(ref, {
    uid: u.uid,
    displayName: u.displayName || 'Bidder',
    playerIds,
    count: playerIds.length,
    submitted: true,
  });
}

/** Host watches submissions live for the panel. */
watchAcceleratePicks(spaceId: string): Observable<AcceleratePick[]> {
  const ref = collection(this.firestore, `spaces/${spaceId}/acceleratePicks`);
  return collectionData(ref, { idField: 'uid' }) as Observable<AcceleratePick[]>;
}

/** Host: finish selection → build the deduped allowlist and go ACTIVE. */
async finishAccelerate(spaceId: string): Promise<number> {
  const picksRef = collection(this.firestore, `spaces/${spaceId}/acceleratePicks`);
  const picksSnap = await getDocs(picksRef);

  // 1. Union + dedup all submitted playerIds (host's own picks included)
  const allow = new Set<string>();
  picksSnap.forEach(d => (d.data()['playerIds'] as string[]).forEach(id => allow.add(id)));
  const allowList = [...allow];
  if (allowList.length === 0) throw new Error('No players were selected.');

  // 2. Revert any SELECTED-UNSOLD players back to UNBIDDEN (delete sparse doc)
  const playersRef = collection(this.firestore, `spaces/${spaceId}/players`);
  const existing = await getDocs(query(playersRef, where('status', '==', 'UNSOLD')));
  const batch = writeBatch(this.firestore);
  existing.forEach(d => { if (allow.has(d.id)) batch.delete(d.ref); });

  // 3. Flip the space into ACTIVE accelerate mode
  const spaceRef = doc(this.firestore, 'spaces', spaceId);
  batch.update(spaceRef, {
    acceleratedPlayerIds: allowList,
    acceleratePhase: 'ACTIVE',
    auctionStatus: 'LIVE',
  });

  await batch.commit();

  // 4. (optional) clear picks subcollection in a second batch
  return allowList.length;
}
```

> Note: `selected-UNSOLD revert` only deletes docs for players that were UNSOLD **and**
> chosen. Upcoming UNBIDDEN players need nothing — they're already eligible and the
> allowlist filters out the unwanted ones. This is what keeps the write count tiny.

---

## 8. UI components (all fed by already-cached data)

### 8.1 Confirmation popup (host)
"Accelerate the auction? The current player will finish, then everyone picks the players
they still want. The rest of the pool is skipped." → Cancel / Accelerate.

### 8.2 Selection modal (everyone, shown when `acceleratePhase === 'SELECTING'`)
- Source list = `unsoldPlayers()` ∪ `upcomingPlayers()` — **both already exist as computed
  signals built from the cached merge.** No fetch.
- One scrollable, searchable list. Each row: photo, name, role, base price, a checkbox.
- Group/label by role or set for scanability; show a live "N selected" counter.
- Footer: **Submit** (writes the pick doc). After submit, show "Submitted ✓ — you can
  still edit and resubmit until the host starts."
- Accessibility: checkboxes are real `<input type="checkbox">`, keyboard reachable;
  modal traps focus; `role="dialog"`.

### 8.3 Host submission panel (host only, during SELECTING)
- Fed by `watchAcceleratePicks(spaceId)`.
- Lists each manager: ✓ submitted (N players) / ⏳ waiting.
- Host also gets the selection modal to make their own picks.
- **Finish & Start** button → shows a loader while `finishAccelerate` runs → then the
  reveal modal. Disabled if zero total selections.

### 8.4 "Accelerated Set is starting" reveal (everyone, on `ACTIVE`)
- Triggered by the space stream flipping to `acceleratePhase === 'ACTIVE'`.
- Brief branded overlay ("Accelerated Set — N players") then the normal auction UI
  resumes. The loader you asked for covers the host's compute/commit window in 8.3; this
  reveal is the celebratory hand-off for everyone.

---

## 9. Cost analysis (free-tier friendly)

| Action | Firestore writes | Firestore reads | RTD |
|---|---|---|---|
| Build selection list (per client) | 0 | 0 (uses cached `players()`) | 0 |
| Host requests accelerate | 1 (space) | 1 (tx get) | 0 |
| Each participant submits | 1 (their pick doc) | 0 | 0 |
| Host live submission panel | 0 | N picks (streamed once + deltas) | 0 |
| **Finish** (the big one) | 1 space + *k* deletes (k = selected-unsold only) | N picks + (UNSOLD docs) | 0 |
| Skipped upcoming players | **0** | **0** | 0 |

The line that matters: **skipped players cost nothing.** Compare to the naive "mark every
skipped player" design which would be ~280 writes per accelerate. For a 3–7 person room,
the entire feature is a few dozen ops, comfortably inside the 20k/day free write limit.

---

## 10. Security rules (add)

```
match /spaces/{spaceId}/acceleratePicks/{uid} {
  allow read: if isMember(spaceId);
  allow write: if request.auth.uid == uid && isMember(spaceId);
}
```
- `acceleratedPlayerIds`, `acceleratePhase`, and the `PAUSED`/`LIVE` transitions on the
  space doc must be writeable **only by the host** (`createdBy`). The service already
  guards this in transactions; mirror it in rules.

---

## 11. Edge cases & how they're handled

1. **Player on the block when host accelerates** → `PENDING`; current player finishes via
   the existing close flow, then `queueNextPlayer` diverts to `SELECTING`.
2. **A manager never submits** → host can still Finish; their picks simply aren't in the
   union. Panel shows them as "waiting" so the host decides.
3. **Nobody picks anything** → `finishAccelerate` throws; Finish button is disabled when
   total = 0. Host can cancel accelerate instead.
4. **Same player picked by 2+ managers** → `Set` union dedupes automatically.
5. **Selected player was UNSOLD** → its sparse doc is deleted (reverts to UNBIDDEN) so the
   picker can serve it again.
6. **Participant rejoins mid-SELECTING** → space stream gives them `acceleratePhase`, they
   get the modal, can submit. (Your existing rejoin loader logic is unaffected.)
7. **Accelerated pool exhausts** → `eligibleUnbidden()` returns empty → existing
   "auction concluded" branch in `queueNextPlayer` runs → `endAuction()`. No new
   conclusion path needed.
8. **Host abandons during SELECTING** → existing host-leave guard still applies; add an
   "Cancel Accelerate" affordance that clears `acceleratePhase` and resumes `LIVE`.

---

## 12. Implementation checklist (phased)

**Phase 1 — data & service (no UI)**
- [ ] Add `acceleratePhase`, `acceleratedPlayerIds` to the `Space` model.
- [ ] Add `AcceleratePick` model.
- [ ] Add service methods: `requestAccelerate`, `enterAccelerateSelection`,
      `submitAcceleratePicks`, `watchAcceleratePicks`, `finishAccelerate`,
      `cancelAccelerate`.
- [ ] Add `eligibleUnbidden()` helper; route `queueNextPlayer` / `startNextPlayer` /
      `upcomingPlayers` through it.
- [ ] Add the `PENDING` branch at the top of `queueNextPlayer`.
- [ ] Suppress per-set completion overlay when `ACTIVE`.

**Phase 2 — UI**
- [ ] Accelerate button + confirm modal (host, visible when LIVE & not already accelerating).
- [ ] Selection modal (everyone) bound to `unsoldPlayers() ∪ upcomingPlayers()`.
- [ ] Host submission panel bound to `watchAcceleratePicks`.
- [ ] Finish loader + "Accelerated Set is starting" reveal modal.

**Phase 3 — hardening**
- [ ] Firestore security rules for picks + host-only space transitions.
- [ ] Cancel-accelerate path.
- [ ] Edge-case passes (empty union, non-submitters, rejoin).
- [ ] Reduced-motion variants for the new overlays.

---

## 13. Open questions for you

1. **Single set vs. preserve sets:** I'm proposing the accelerated pool plays as **one
   flat random pool** labelled "Accelerated Set". Do you instead want it to keep the
   original set order (Marquee first, then BA1, etc.)? Flat is simpler and matches your
   "auto-generated as Accelerated Set" wording.
2. **Pick ordering:** within the accelerated set, keep your current **random** pick, or
   order by base price (marquee-style, most expensive first)?
3. **Picks storage:** Firestore subcollection (my recommendation) vs. RTD (slightly
   cheaper). Fine to start with Firestore?
4. **Non-submitters:** if a manager doesn't submit before the host hits Finish, are they
   simply excluded (current proposal), or should Finish be blocked until everyone submits?
```
