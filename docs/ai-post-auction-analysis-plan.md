# AI Post-Auction Analysis — Setup & Architecture Plan

Planning notes from the FCM/voice/AI-analysis discussion. Not implemented yet.

## What it does

Instead of exporting a PDF and manually feeding it into an external LLM
(ChatGPT/Gemini), integrate the LLM call directly into the app: once an
auction concludes, take every team's roster (`{ teamName, players: [{name,
role, soldPrice}], totalSpend, budgetLeft }`) and send it to Gemini for a
one-shot written analysis — best-value picks, overspends, squad balance
gaps, per-team narrative. Rendered on the post-auction-analysis page instead
of (or alongside) the raw stats.

## Model & cost

- **Model:** `gemini-2.5-flash` — free tier, no billing account required.
- **Pricing if ever metered:** $0.30 /1M input tokens, $2.50 /1M output
  tokens (Standard tier, confirmed from `ai.google.dev/gemini-api/docs/pricing`).
- **Per-call size estimate:** ~7 teams × up to ~20 players each ≈ 140 roster
  entries ≈ 2,000–3,000 input tokens + prompt instructions; ~500–1,500 output
  tokens. Total ≈ 3,000–4,500 tokens per call.
- **Call frequency:** one call per concluded auction room (triggered from
  `endAuction()`), not per-bid, not per-viewer. Low enough volume that free
  tier should never be a binding constraint at current scale.
- **Exact free-tier RPM/TPM/RPD:** no longer published on the static docs
  page — Google now routes to a per-account dashboard at
  `aistudio.google.com/rate-limit`. Check that page once a key exists rather
  than trusting any hardcoded number here (it can change without a docs
  update).
- **Gemini Pro subscription (consumer app) grants NO extra API quota.** The
  developer API is a fully separate product from the consumer app — get the
  key from **Google AI Studio**, not through the Pro subscription.

## Tier structure (no billing account needed)

| Tier | Requirement | Spend cap |
|---|---|---|
| Free | Active project, no billing account | $0 |
| Tier 1 | Link a billing account | $250 |
| Tier 2 | $100+ paid, 3+ days since first payment | $2,000 |
| Tier 3 | $1,000+ paid, 30+ days since first payment | $20,000+ |

Staying on Free tier means no card attached at all — zero risk of a
surprise bill.

## Why the key can't live in the Angular app

This project's own `environment.ts` already draws the right line: the
Firebase web config is safe to ship because it's a public identifier
protected by Firestore Security Rules, not a secret. A Gemini API key has no
equivalent protection — whoever holds the string is fully authorized to use
it. Shipping it in `environment.ts` means:

- Anyone can grab it from the bundled JS or Network tab
- Bots actively scan public repos/bundles for the `AIzaSy...` key prefix
- Whoever finds it can burn your quota or, if you exceed free tier, run up
  a bill on your account

## Architecture: separate backend repo, deployed on Vercel

The frontend is a static Angular build with no server process — that's why
it has no Dockerfile and doesn't need one; Vercel/Firebase Hosting just
serves the compiled `dist/` output over a CDN.

The AI analysis needs an actual secret-holding server, so it's a **new,
separate repo** — a small FastAPI service, deployed on Vercel (Vercel
supports Python via serverless functions).

```
ai-analysis-server/
├── main.py              # FastAPI app, reads os.environ["GEMINI_API_KEY"]
├── requirements.txt
├── vercel.json           # Vercel Python runtime config
├── .env                  # GEMINI_API_KEY=... — gitignored, local dev only
└── .gitignore             # must include .env
```

- **Local dev:** `.env` file (gitignored), loaded via `os.environ`.
- **Production:** set `GEMINI_API_KEY` in the Vercel dashboard → Project →
  Settings → Environment Variables, scoped to Production (and
  Preview/Development as needed). Vercel encrypts env vars at rest and
  injects them into the runtime — same `os.environ["GEMINI_API_KEY"]` call
  works identically in both places; only where the value comes from changes.
  Confirmed from Vercel's own docs: "These values are encrypted at rest...
  It is safe to use both non-sensitive and sensitive data, such as tokens."
- **No Docker needed** — Vercel handles the Python serverless runtime
  directly, no container build step required on our end.

### Custom domain

Vercel supports subdomain-per-project under one root domain, e.g.:
- `app.yourdomain.com` → Angular frontend project
- `api.yourdomain.com` → FastAPI analysis backend project

Each is configured independently under that project's Settings → Domains,
with a CNAME pointed at Vercel from the domain registrar.

### Endpoint shape

`POST /api/auction/{spaceId}/analyze`

- Verifies the caller's Firebase ID token (must exist — otherwise anyone who
  finds the URL can hit it directly and burn quota even without ever seeing
  the key).
- Reads the space's roster server-side (ideally via Admin SDK / Firestore
  read using `spaceId`, not client-supplied roster data, so the client can't
  forge fake input).
- Calls Gemini, requests a **structured JSON response** (best-pick,
  most-overpaid, squad-balance-score, per-team narrative) rather than free
  prose, so the frontend can render it as UI components.
- Angular calls this endpoint via `HttpClient` with the user's Firebase ID
  token in the `Authorization` header.

### Failure handling

If the Gemini call fails (quota exhausted, network hiccup, timeout), don't
block the post-auction page — show squad stats without the AI writeup and
expose a "regenerate analysis" retry action.

## Vercel env vars vs. GCP Secret Manager / ConfigMap

Vercel doesn't split "plain config" and "secrets" into two primitives the
way GCP does with ConfigMaps vs. Secret Manager — every Environment Variable
on Vercel gets encrypted-at-rest treatment automatically, functionally
closer to Secret Manager than a ConfigMap. Known gaps vs. GCP, acceptable at
this project's scale:

- Access control is per-project/team-member, not per-secret IAM roles
- No built-in audit log of who viewed a given value
- No versioning/rotation history — a redeploy just picks up the latest value

## Open items / not yet decided

- Exact JSON schema for the Gemini response (fields for best-value pick,
  overspend flag, squad-balance score, narrative text per team)
- Whether the FastAPI server reads Firestore directly (Admin SDK) or expects
  the Angular client to pass roster data (leaning toward server-side read,
  see Endpoint shape above)
- Retry/caching strategy so re-opening the post-auction page doesn't
  re-trigger a fresh Gemini call every time
