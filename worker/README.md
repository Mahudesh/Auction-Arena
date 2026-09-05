# Auction Arena — AI Draft Analysis Worker

A single Cloudflare Worker endpoint (`POST /analyze`) that generates the
post-auction AI scouting report.

## What it does

1. Verifies the caller's **Firebase ID token** (only real, logged-in users).
2. Confirms the caller is the **host** of the space (`spaces/{id}.createdBy`).
3. Writes `analyses/{spaceId}` = `pending` in Firestore.
4. Asks **Gemini** for a detailed per-team report (structure enforced by a
   `responseSchema`).
5. Validates the JSON (parses + every requested team present).
6. Writes `analyses/{spaceId}` = `done` with the report as a JSON string.

The Angular app listens to `analyses/{spaceId}` and renders when `status` is `done`.

## One-time setup

You need two secrets:

- **`GEMINI_API_KEY`** — from Google AI Studio (https://aistudio.google.com/apikey).
- **`FIREBASE_SERVICE_ACCOUNT`** — the whole service-account JSON. Get it from
  Firebase Console → Project Settings → Service accounts → *Generate new private
  key*. This downloads a `.json` file — its entire contents go into this secret.

### Local development (`wrangler dev`)

Create `worker/.dev.vars` (git-ignored) — this is the only place secrets live locally:

```
GEMINI_API_KEY=your-gemini-key
FIREBASE_SERVICE_ACCOUNT={"type":"service_account","project_id":"collab-platform-8adc1", ... }
```

> The `FIREBASE_SERVICE_ACCOUNT` value must be the JSON on a **single line**.

Then:

```bash
cd worker
npx wrangler dev        # serves on http://localhost:8787
```

### Production (deploy)

```bash
cd worker
npx wrangler secret put GEMINI_API_KEY            # paste key, Enter
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT  # paste whole JSON, Enter
npx wrangler deploy
```

After deploy, set `ALLOWED_ORIGIN` in `wrangler.toml` to your Pages URL
(e.g. `https://auction-arena-ex0.pages.dev`) and redeploy, to lock CORS down
from `*` to just your site.

## Manual test

Get a Firebase ID token for a logged-in host (in the browser console of the app:
`await firebase.auth().currentUser.getIdToken()` — or from the app's AuthService),
then:

```bash
curl -X POST http://localhost:8787/analyze \
  -H "Authorization: Bearer <ID_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "spaceId": "SPACE_ID",
    "spaceName": "Test Room",
    "maxBudget": 12000,
    "teams": [
      { "teamId": "MI", "teamName": "Mumbai Indians", "managerName": "Mahudesh",
        "purseSpent": 400, "purseLeft": 11600,
        "squad": [ { "name": "Jasprit Bumrah", "role": "Bowler", "nationality": "India", "price": 400, "basePrice": 200 } ] }
    ]
  }'
```

Expect `{ "ok": true }`, and `analyses/SPACE_ID` populated in Firestore.
