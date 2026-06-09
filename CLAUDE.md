# Collab Platform — Project Guide & Engineering Standards

## What this project is
A small real-time collaboration platform built to **learn Firebase/Firestore through a real app**.
The goal is understanding, not shipping a Discord competitor. But the code must still be written
to **professional, production-grade standards** — this is a learning project AND a craft project.

## Working style (how the user wants to collaborate)
- **Build → Explain → Ask → Explain deeper.** Implement a feature, explain what was built and the
  Firebase concept behind it, then answer the user's follow-up questions hands-on.
- The user already knows backend concepts. Lean on that; don't over-explain general programming.
- Explain the *Firebase concept* behind each feature, not just the code.

## Command execution rule
- The **user runs install commands themselves** (`npm install`, firebase CLI installs, scaffolds).
  Give them the exact command + explain what it does, then they paste output back.
- All other commands (reads, edits, generates, builds for verification) — run directly.

## Tech stack
- **Angular 20** (standalone components, signals, no NgModules) — Node 20.x (do NOT use Angular 22+, needs Node 22+)
- **Firebase Auth** (Google sign-in)
- **Cloud Firestore** (NoSQL, real-time)
- **Firebase Hosting** (deploy)
- **@angular/fire** — official Angular wrapper for the Firebase SDK
- **FastAPI** — added later, ONLY for sending FCM push (uses Firebase Admin SDK)

## Architecture decisions
- **Firebase is the backend** for V1. Angular talks directly to Firestore/Auth via the client SDK.
  No server we run, no REST API we write — access control is via **Security Rules**.
- **FCM = Option B**: Angular writes announcements **directly to Firestore** (so we learn Security
  Rules), and FastAPI is used **only** to send FCM pushes via the Admin SDK. FastAPI never becomes
  the data-write path — that would bypass Rules and defeat the learning goal.
- **Plan: stay on the free Spark tier.** FCM itself is free. Only Cloud Functions force Blaze — and
  we deliberately avoid Cloud Functions by using FastAPI for the send-trigger.

## Secrets & configuration standards
- Config lives in `src/environments/environment.ts` (dev) and `environment.prod.ts` (prod).
  Production build swaps them via `fileReplacements` in `angular.json`. Import sites always import
  from `environments/environment`.
- The **Firebase web config is NOT secret** — public client IDs that ship to the browser. Safe to commit.
  Security comes from Firestore Rules, never from hiding these.
- The **Admin SDK service-account key** (for FastAPI) IS a real secret. It must live OUTSIDE the repo
  and be git-ignored. Never commit it, never paste it into client code.

## Coding standards (Angular)
- **Standalone components**; declare deps in the component's `imports` array.
- **Signals** for component state (`signal`, `computed`); use the new control flow (`@if`, `@for`).
- **All Firebase access goes through injectable services** (e.g. `AuthService`, `RoomService`).
  Components stay thin — no Firestore calls directly in components.
- **Strict typing**: no `any`. Define interfaces/models for Firestore documents in `src/app/models/`.
- Use **RxJS observables** from AngularFire (`collectionData`, `docData`) for real-time streams;
  unsubscribe via `takeUntilDestroyed` or the `async` pipe.
- Prettier config is in `package.json` (100 cols, single quotes). Keep code formatted.
- Folder layout: `core/` (services, guards), `features/<feature>/` (feature components),
  `models/` (interfaces), `shared/` (reusable UI).

## Product model (decided with user)
- A "room" is called a **Space** in all UI/code (collection: `spaces`).
- **Public** spaces show in a Discover list; anyone can join. **Private** spaces are hidden,
  join-by-code only. `visibility: 'public' | 'private'` field decides.
- **Announcements: owner-only posts, members read.** (Role-based rule.) Future chat = everyone posts.
- Dashboard = "My spaces" (`array-contains` uid) + "Discover" (`visibility == public`) + Join-by-code.

## Firestore data model (V1)
```
spaces/{spaceId}
  name: string
  visibility: 'public' | 'private'
  createdBy: uid                      # identity key + the only one allowed to post announcements
  createdByName: string               # DENORMALIZED creator name (cheap reads)
  createdByEmail: string              # DENORMALIZED creator email (display/contact copy)
  joinCode: string                    # 6-char code (ambiguous chars removed)
  createdAt: timestamp
  members: uid[]                      # array → array-contains queries + membership rules
  announcements/{announcementId}      # subcollection (Feature 4)
    text: string
    authorName: string                # DENORMALIZED (copied, not joined)
    authorUid: uid
    createdAt: timestamp
```
NoSQL mindset: model data around how it's READ; denormalize freely; no JOINs.
Identity rule: uid is the key for logic/Rules; name/email are display copies only.

## Gotchas learned
- AngularFire listener APIs (`collectionData`/`docData`) MUST run in an injection context. When
  called lazily (inside `switchMap`, event handlers, etc.) wrap them in
  `runInInjectionContext(this.injector, () => ...)` or you get "called outside injection context".
- Don't set a signal inside a `computed` that's only read in a branch gated by that same signal —
  it creates a circular dependency (the computed never runs). Track "loaded" via `.pipe(tap(...))`.
- Firestore has NO cascade delete: deleting a doc orphans its subcollections. Delete children first.
- Owner can delete a space (space-detail page, two-step confirm) → removes announcements then the space.

## Index note
My-spaces and Discover queries currently sort newest-first IN MEMORY (sortByNewest) to avoid a
composite index. Adding Firestore `orderBy('createdAt')` to those `where(...)` queries WILL require
a composite index — planned as the dedicated "Firestore indexes" learning moment.

## Build order (feature by feature)
1. ✅ Scaffold + environments + standards
2. ✅ Google Login (Auth, the `uid` concept) — public animated landing page at `/` with the
   Google CTA; protected `/dashboard` behind `authGuard`. Routes/components use standard names
   (landing, dashboard) — NOT generic "home". Landing reflects auth state (CTA → "Go to Dashboard"
   when signed in) so the back button never shows a bare login screen.
3. ✅ Create + real-time list of Rooms (`addDoc`, `serverTimestamp`, `collectionData`/`onSnapshot`).
   Dashboard lists all rooms live; create-room modal; each room gets a `joinCode`. Bundle budget
   raised to 800kB/1.5MB in angular.json (Firebase SDK is large; this is expected).
3.5 ✅ Spaces refined: public/private visibility, My Spaces + Discover + Join-by-code
   (`array-contains`, `==`, `arrayUnion`, one-off `getDocs`). Renamed room→Space everywhere.
4. ✅ Space detail page (`/spaces/:id`) + Announcements subcollection, owner-only post, real-time
   (`collectionData`). Includes reactions (map `reactions.{emoji}` of uid[] via arrayUnion/Remove on
   a dotted field path — NOT increment, so toggling + no double-count), pin (boolean, pinned-first
   sorted in memory), edit/delete own post (`updateDoc`/`deleteDoc`). Click a space card → detail.
   `users/{uid}` collection written on login (getDoc → setDoc merge; createdAt once, lastLoginAt each).
   auto-animate (`@formkit/auto-animate`, AutoAnimateDirective) on the spaces grids + announcement feed.
   Toasts top-right with slide-in. ToastService + ToastContainer at app root.
5. Security Rules (lock everything down — built open first, then secured, to see the difference)
Later: FastAPI + FCM, chat, file sharing, polls.

## Verification
- After each feature, run `ng build` to confirm it compiles before declaring done.
