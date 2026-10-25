<div align="center">

# 🏏 Auction Arena

### Real-time multiplayer IPL 2026 auction platform with AI-powered squad analysis

[![Live Demo](https://img.shields.io/badge/▶_Live_Demo-auction--arena.space-6366F1?style=for-the-badge)](https://auction-arena.space)

![Angular](https://img.shields.io/badge/Angular_20-DD0031?style=flat-square&logo=angular&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS_v4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase_RTDB_+_Firestore-FFCA28?style=flat-square&logo=firebase&logoColor=black)
![Cloudflare](https://img.shields.io/badge/Cloudflare_Workers_+_Pages-F38020?style=flat-square&logo=cloudflare&logoColor=white)
![Gemini](https://img.shields.io/badge/Google_Gemini-8E75B2?style=flat-square&logo=googlegemini&logoColor=white)

<br/>

<img src="docs/screenshots/landing.webp" alt="Auction Arena landing page" width="900"/>

</div>

---

## ✨ At a glance

| 🧑‍🤝‍🧑 Managers per room | 🏏 Player pool | 💰 Budget per team | ⏱️ Bid timer | 🃏 RTM cards |
|:---:|:---:|:---:|:---:|:---:|
| **Up to 10** | **620+ IPL 2026 players** | **₹120 Cr** | **20s, resets on every bid** | **5 per team** |

Host a full IPL-style franchise auction with friends: create a room, claim a franchise, and bid live against up to 9 other managers. When the hammer falls, an **AI scout** grades every squad.

---

## 🚀 Features

### ⚡ Real-time bidding
- **Conflict-free bids** using Firebase Realtime Database transactions. Each bid is validated atomically (player on the block, timer still running, purse available, not already the highest bidder).
- **Shared server-side deadline**, so every client counts down to the exact same moment.
- **Live bid stream** keeping the last 30 bids, with instant UI updates for every manager in the room.

### 🃏 Official IPL rules
- **Right-to-Match (RTM)**: reclaim a former player by matching the winning bid, with a counter-offer flow between bidder and claimant.
- RTM limits enforced: **5 cards per team**, **max 2 on uncapped Indian players**, budget-aware validation.
- **Accelerated auction** mode where managers shortlist unsold players for a fast final round.

### 🤖 AI Insight Report
- Post-auction analysis of every squad, powered by **Google Gemini** running on a **serverless Cloudflare Worker**.
- **Schema-enforced JSON output**, plus validation that every team is covered and every player named actually belongs to that squad (guards against hallucinated players).
- Considers squad balance, prices paid vs. value, overpays, home-ground conditions and a predicted playing XI.
- Exportable as a **PDF report**.

### 💬 Room experience
- Google sign-in, host controls (ban members, configure budget and timer).
- Live chat with emoji reactions, announcements board, join/leave toasts.
- Guided feature tour and in-app rules board.

---

## 🏗️ Architecture

```
            ┌──────────────────────────────┐
            │   Angular 20 SPA (Signals)   │   Cloudflare Pages
            │   Tailwind CSS · PrimeIcons  │   auction-arena.space
            └──────┬───────────────┬───────┘
                   │               │
     live state    │               │  durable data
                   ▼               ▼
   ┌───────────────────────┐   ┌───────────────────────┐
   │ Firebase Realtime DB  │   │      Firestore        │
   │ biddingState · RTM    │   │ rooms · squads ·      │
   │ chat · picks          │   │ budgets · analyses    │
   └───────────────────────┘   └───────────▲───────────┘
                                           │ writes report
   POST /analyze (Firebase ID token)       │
   ──────────────────────────► ┌───────────┴───────────┐
                               │  Cloudflare Worker    │──► Google Gemini
                               │  auth · host check ·  │    (structured JSON)
                               │  validation           │
                               └───────────────────────┘
```

**Why two databases?** Fast-changing auction state (current bid, timer, RTM phase) lives in **Realtime Database** for low-latency transactions. Settled results (squads, purses, reports) go to **Firestore** through transactions and batched writes.

---

## 🛠️ Tech stack

| Layer | Technology |
|---|---|
| **Frontend** | Angular 20 (standalone + Signals), TypeScript, Tailwind CSS v4, PrimeIcons |
| **Real-time** | Firebase Realtime Database (transactions, listeners) |
| **Data & Auth** | Cloud Firestore, Firebase Auth (Google sign-in) |
| **AI** | Google Gemini via Cloudflare Workers (structured output) |
| **Hosting** | Cloudflare Pages (SPA) + Cloudflare Workers (AI API) |
| **Observability** | Firebase Analytics, PostHog, global error handler |
| **Exports** | html2canvas + jsPDF |

---

## 🧑‍💻 Run locally

```bash
git clone https://github.com/Mahudesh/Auction-Arena.git
cd Auction-Arena
npm install
npm start          # http://localhost:4200
```

Add your Firebase config in `src/environments/`.

**AI worker** (optional):
```bash
cd worker
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put FIREBASE_SERVICE_ACCOUNT
npx wrangler deploy
```

---

## 🗺️ Roadmap
- [ ] Push notifications for auction start and outbid alerts (FCM)
- [ ] Auction replays and bid history timeline
- [ ] Head-to-head squad comparison

---

<div align="center">

Built by **[Mahudesh M](https://www.linkedin.com/in/mahudesh-m/)** · ⭐ Star the repo if you enjoyed it!

</div>
