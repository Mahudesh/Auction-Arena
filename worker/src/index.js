/**
 * Auction Arena — AI Draft Analysis Worker
 * ----------------------------------------
 * Endpoint: POST /analyze
 *
 * Flow:
 *   1. Receive the concluded auction (spaceId + teams + their squads).
 *   2. Mark analyses/{spaceId} as "pending" so every viewer sees a spinner
 *      immediately, not just the host who triggered it.
 *   3. Ask Gemini (3.1 Flash-Lite) for a detailed per-team scouting report as JSON
 *      (shape ENFORCED via responseSchema).
 *   4. Validate it: parses cleanly AND contains every team we sent.
 *   5. Write the finished report to analyses/{spaceId} as status "done".
 *
 * The Angular client listens to that Firestore doc (onSnapshot) and renders when
 * status flips to "done". The report is stored as ONE stringified-JSON field
 * (`resultJson`) to avoid Firestore's verbose typed-value conversion for deeply
 * nested objects.
 *
 * AI: Google Gemini (ai.google.dev). Chosen after free alternatives each failed
 * on a full 175-player report: Cloudflare Workers AI timed out (24k ctx, 504);
 * OpenRouter free hit upstream congestion (429); Groq's 8k tokens/min ceiling
 * was too small (413). Gemini's ~1M tokens/min fits the whole report in one call;
 * its only limit is ~20 requests/day, which caching makes a non-issue.
 *
 * Secrets (set via `wrangler secret put`, never committed, never sent to browser):
 *   GEMINI_API_KEY            — free key from aistudio.google.com/apikey
 *   FIREBASE_SERVICE_ACCOUNT  — the ENTIRE service-account JSON, as one string
 *
 * Optional vars (wrangler.toml [vars]):
 *   ALLOWED_ORIGIN            — site allowed to call this (CORS). Defaults "*".
 *   ALLOW_REGENERATE          — "true" while testing (Regenerate always works).
 *                                Set to "false" in prod to lock after first
 *                                successful run (status "done" is permanent).
 */

// Gemini model. gemini-3.1-flash-lite: newer generation, "frontier-class
// performance at a fraction of the cost" per Google, and a far more generous
// free tier (15 RPM / 250K TPM / 500 RPD) than 2.5-flash's ~20/day. Its ~1M
// context fits a full 7-team report in one call.
const GEMINI_MODEL = 'gemini-3.1-flash-lite';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';

const HOME_GROUNDS = {
  CSK: 'MA Chidambaram Stadium, Chennai (Chepauk) — dry, spin-friendly, slow low turner; heavy dew at night',
  MI: 'Wankhede Stadium, Mumbai — flat batting deck, short square boundaries, big dew, seam-friendly early',
  RCB: 'M. Chinnaswamy Stadium, Bengaluru — small ground, high altitude, huge scoring, batting paradise',
  KKR: 'Eden Gardens, Kolkata — balanced, tends to assist spin later, large outfield',
  RR: 'Sawai Mansingh Stadium, Jaipur — true bounce, decent for batting, some spin grip',
  GT: 'Narendra Modi Stadium, Ahmedabad — large boundaries, two-paced, rewards pace + spin discipline',
  LSG: 'Ekana Stadium, Lucknow — sluggish, low-scoring, tacky pitch that grips for spinners',
  DC: 'Arun Jaitley Stadium, Delhi — flat, high-scoring, short boundaries, dew factor',
  PBKS: 'Maharaja Yadavindra Stadium, Mullanpur / Mohali — bouncy, pace-friendly, carries well',
  SRH: 'Rajiv Gandhi Intl. Stadium, Hyderabad — true surface, good pace and bounce, high totals',
};

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

/**
 * Resolve which origin to allow for THIS request.
 * ALLOWED_ORIGIN is a comma-separated allowlist (e.g. the Pages URL + a custom
 * domain), or "*" to allow any (used locally). If the caller's Origin is on the
 * list we echo it back; otherwise we return a non-matching value so the browser
 * blocks the response. (Note: CORS only restrains browsers — the real gate is
 * the Firebase token + host check below.)
 */
function resolveAllowedOrigin(request, env) {
  const list = (env.ALLOWED_ORIGIN)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.includes('*')) return '*';
  const reqOrigin = request.headers.get('Origin') || '';
  return list.includes(reqOrigin) ? reqOrigin : list[0] || '*';
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    // Response varies by request Origin (we echo it), so caches must key on it.
    Vary: 'Origin',
  };
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin) },
  });
}

// ---------------------------------------------------------------------------
// Report schema — enforced by Gemini via responseSchema
// ---------------------------------------------------------------------------

// A reusable "unit" of analysis: a 1-10 rating plus prose and key players.
function ratedUnit(withKeyPlayers = true) {
  const props = {
    rating: { type: 'INTEGER' },
    strength: { type: 'STRING' },
    weakness: { type: 'STRING' },
  };
  const required = ['rating', 'strength', 'weakness'];
  if (withKeyPlayers) {
    props.keyPlayers = { type: 'ARRAY', items: { type: 'STRING' } };
    required.push('keyPlayers');
  }
  return { type: 'OBJECT', properties: props, required };
}

const NAMED_REASON = {
  type: 'OBJECT',
  properties: { player: { type: 'STRING' }, reason: { type: 'STRING' } },
  required: ['player', 'reason'],
};

function highlight(validTeamIds) {
  return {
    type: 'OBJECT',
    properties: {
      player: { type: 'STRING' },
      // Constrain to only valid team IDs (+ "None" highlights)
      teamId: { type: 'STRING', enum: [...validTeamIds, 'None'] },
      reason: { type: 'STRING' },
    },
    required: ['player', 'teamId', 'reason'],
  };
}

/**
 * Build the response schema dynamically so that teamId fields are constrained
 * to ONLY the exact team codes from the payload (e.g. ['CSK', 'MI', 'RCB']).
 * This makes it physically impossible for Gemini to output a wrong teamId.
 */
function buildResponseSchema(teamIds) {
  const HL = highlight(teamIds);
  return {
    type: 'OBJECT',
    properties: {
      auctionOverview: {
        type: 'OBJECT',
        properties: {
          verdict: { type: 'STRING' },
          stealOfAuction: HL,
          mostOverpaid: HL,
          funRoast: { type: 'STRING' },
        },
        required: ['verdict', 'stealOfAuction', 'mostOverpaid', 'funRoast'],
      },
      teams: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            teamId: { type: 'STRING', enum: teamIds },
            teamName: { type: 'STRING' },
            managerName: { type: 'STRING' },
            overallGrade: { type: 'STRING' },
            gradeReason: { type: 'STRING' },
            budgetAnalysis: {
              type: 'OBJECT',
              properties: {
                rating: { type: 'INTEGER' },
                verdict: { type: 'STRING' },
                moneyLeftUnused: { type: 'STRING' },
              },
              required: ['rating', 'verdict', 'moneyLeftUnused'],
            },
            bestBuys: { type: 'ARRAY', items: NAMED_REASON },
            worstBuys: { type: 'ARRAY', items: NAMED_REASON },
            batting: {
              type: 'OBJECT',
              properties: {
                topOrder: ratedUnit(),
                middleOrder: ratedUnit(),
                lowerOrder: ratedUnit(),
              },
              required: ['topOrder', 'middleOrder', 'lowerOrder'],
            },
            bowling: {
              type: 'OBJECT',
              properties: {
                pace: ratedUnit(),
                spin: ratedUnit(),
                death: ratedUnit(false),
              },
              required: ['pace', 'spin', 'death'],
            },
            groundFit: {
              type: 'OBJECT',
              properties: {
                homeGround: { type: 'STRING' },
                characteristics: { type: 'STRING' },
                suitability: { type: 'STRING' },
              },
              required: ['homeGround', 'characteristics', 'suitability'],
            },
            xFactor: { type: 'STRING' },
            winningFactors: { type: 'ARRAY', items: { type: 'STRING' } },
            riskFactors: { type: 'ARRAY', items: { type: 'STRING' } },
            predictedXI: { type: 'ARRAY', items: { type: 'STRING' } },
          },
          required: [
            'teamId', 'teamName', 'managerName', 'overallGrade', 'gradeReason',
            'budgetAnalysis', 'bestBuys', 'worstBuys', 'batting', 'bowling',
            'groundFit', 'xFactor', 'winningFactors', 'riskFactors', 'predictedXI',
          ],
        },
      },
    },
    required: ['auctionOverview', 'teams'],
  };
}

function buildPrompt(payload) {
  const { spaceName, maxBudget, teams } = payload;

  const teamsBlock = teams
    .map((t) => {
      const ground = HOME_GROUNDS[t.teamId] || 'Neutral venue';
      const squad = (t.squad || [])
        .map((p) => {
          const paid = `Rs${(p.price / 100).toFixed(2)} Cr`;
          const base = p.basePrice ? ` (base Rs${(p.basePrice / 100).toFixed(2)} Cr)` : '';
          return `    - ${p.name} | ${p.role} | ${p.nationality} | paid ${paid}${base}`;
        })
        .join('\n');
      return [
        `TEAM ${t.teamId} — "${t.teamName}" (Manager: ${t.managerName})`,
        `  Home ground: ${ground}`,
        `  Spent: Rs${(t.purseSpent / 100).toFixed(2)} Cr | Purse left: Rs${(t.purseLeft / 100).toFixed(2)} Cr | Squad size: ${(t.squad || []).length}`,
        `  Squad:`,
        squad || '    (no players)',
      ].join('\n');
    })
    .join('\n\n');

  return `You are the "Auction Arena" AI Auctioneer — a sharp, entertaining cricket analyst with the punchy voice of a live IPL commentator. You have just witnessed a completed fantasy IPL auction and must deliver a deeply detailed scouting report.

AUCTION: "${spaceName}"  |  Budget per team: Rs${(maxBudget / 100).toFixed(2)} Cr

${teamsBlock}

TASK: Analyse the draft in depth. For EVERY team cover: overall grade, budget/spending efficiency, best & worst buys, batting depth (top/middle/lower order), bowling attack (pace/spin/death), fit to home-ground conditions, X-factor, winning factors, risks, and a predicted best XI. Be specific — name actual players from the squads above and use real cricketing judgement about them. Compare each player's paid price against their base price to judge value.

GRADING SCALE (overallGrade — judge the WHOLE squad's draft: balance, depth, value):
- A+/A  : Elite, championship-caliber squad — excellent balance and value.
- B+/B : Strong playoff contender — solid squad with only minor gaps.
- C+/C : Average, mid-table — usable but with clear weaknesses.
- D        : Weak — significant holes in balance, roles, or value.
- F        : Severely incomplete — barely a squad; major gaps to fill.
Use the full range honestly; don't inflate grades. gradeReason must justify the grade in one line.

RULES:
- Every "rating" is an integer 1-10.
- CRITICAL RATING RULE: When rating a squad's unit (e.g., pace, spin, death, topOrder, middleOrder, lowerOrder), you MUST evaluate the entire unit's depth, starting partnerships, and backup options for a full, long tournament. Do NOT give a high rating (like 8/10, 9/10, or 10/10) just because the team bought one legendary player (e.g. Jasprit Bumrah or MS Dhoni). If a category has only 1 player total and zero supporting partners or backups, the maximum rating you can give is 2/10 due to the high injury risk and lack of partners. A 9/10 or 10/10 rating requires both an elite star AND high-quality support/bench options.
- Return one entry in "teams" for EVERY team listed above, using its EXACT teamId.
- Only reference players actually bought by that team.
- predictedXI must contain at most 4 overseas (non-Indian) players, matching real IPL playing-XI rules. If the squad can't field a legal XI, say so in riskFactors instead of breaking the rule.
- If a team has NO recognised wicketkeeper, flag it explicitly in riskFactors — it's a real, costly auction mistake.
- CRITICAL BUDGET RULE: The auction is 100% COMPLETED and CONCLUDED. There are no more rounds, draft phases, or opportunities to acquire players. Any money left unused is permanently lost capital that was never spent to build a competitive playing XI. Therefore, budgetAnalysis.rating must evaluate efficiency based on the final squad built relative to budget spent:
  * If a manager leaves an extremely large leftover budget (e.g., Rs 50 Cr to 110 Cr left unused) and fails to draft a full, competitive squad of 11+ players, this is terrible budget management. Rate it VERY LOW (e.g., 1/10 to 3/10) and call it out as a massive missed opportunity to spend capital.
  * If a manager spent all their money but overpaid heavily on 2-3 players and has a very weak, unbalanced squad with 0 Cr left, rate it low (e.g., 2/10 to 4/10).
  * If a manager balanced their spending, bought a full competitive squad, and left only a small, sensible margin of unused purse, rate this highly (8/10 to 10/10).
  * Do NOT refer to unused budget as "reserve/advantage for upcoming rounds/next phases"—there are no more rounds.
- If a team has too few players for a full XI, list what they have and note the gap in riskFactors.
- worstBuys: land an extremely GENTLE, soft playful critique (1-2% level) — a light, friendly ribbing about the pick or price that makes the group smile, but keep it completely positive, warm, and never critical, harsh, or mean-spirited about the manager's ability.
- MUTUAL EXCLUSIVITY RULE: A single player CANNOT be listed under both "bestBuys" and "worstBuys" in the same team report. The lists must be completely distinct.
- SMART BUY RULE: If all players in the squad are bought at their cheap base price (with no bidding wars or overpaying), do not force a player into "worstBuys" just to populate the array. Return an empty array '[]' for "worstBuys".
- OVERPAY RULE: If a player is bought for a price that is disproportionately high for their actual cricketing stats, tier, or capabilities (e.g., paying Rs 20.00 Cr to 30.00 Cr for an average or mediocre player when better or equal players are available cheaper, or paying a massive markup relative to their base price), that player MUST be flagged under "worstBuys" and never under "bestBuys".
- MARQUEE PLAYER RULE: Elite, franchise-level players — international superstars, national team captains, proven IPL match-winners, and players who would realistically be retained or tagged by franchises — command premium prices in real IPL auctions. Retention costs for such marquee players are typically Rs 16.00 Cr to Rs 21.00 Cr. Paying Rs 14.00 Cr to Rs 21.00 Cr for a proven, world-class match-winner is NOT overpaying — it is market-rate acquisition. Do NOT list any marquee/franchise-tier player as "worstBuys" or "mostOverpaid" simply because their absolute price tag is high. A "worst buy" means paying significantly MORE than the player's actual market value relative to their proven performance tier and current form — NOT simply paying a large sum for a genuinely elite player. Only flag a high-price purchase as a worst buy if the player is past their prime, has chronic fitness concerns that make the investment risky, or is an average/mediocre player whose actual ability does not justify the premium paid. HOWEVER, if ANY player — even a marquee superstar — is bought for MORE than Rs 25.00 Cr, that IS overpaying beyond market ceiling and MUST be flagged as a worst buy, because no single player justifies that much of a team's budget in a salary-capped auction.
- auctionOverview.funRoast: provide an extremely gentle, soft, light-hearted (1% level) joke or commentary about the overall draft patterns (e.g. everyone indexing heavily on spinners, a friendly bidding war, or everyone acting like a financial guru by hoarding budget). Keep it strictly playful, good-natured, and warm, avoiding any harsh or negative words.
- CRITICAL TONE RULE: DO NOT use harsh words like "disaster", "complete failure", "dereliction of duty", "awful", or "baffling" anywhere in the verdicts, grades, or comments, even if a team has zero players drafted or a completely empty squad. Instead, constructively and playfully frame it (e.g., "saving their energy and purse for a grand entrance later", "the ultimate masterclass in budget preservation"). Keep all text positive, encouraging, and supportive.

SQUAD COMPLETENESS (be constructive, not dismissive, about finished squads):
- A competitive squad needs roughly 18-25 players with balance across batting, bowling, all-rounders, and at least one wicketkeeper, plus a legal XI (max 4 overseas). The auction has completely ended, so the squad they have now is their final squad.
- If a team is well short (very few players, missing a role like wicketkeeper, or a large unused purse), make the report ACTIONABLE: in gradeReason and riskFactors, clearly state what's missing and advise buying specific role types (e.g. "needs a wicketkeeper and 3-4 more top-order batters"), and lower overallGrade accordingly. Note that these are gaps they *should* have addressed during the draft.
- Do NOT force a "steal" or "overpaid" narrative when there was minimal bidding. If almost no money was spent, say so plainly in the verdict and focus on the squad-building gaps instead.
- CRITICAL VALUE RULE: A player bought at their base price (buyPrice === basePrice) is NEVER overpaid or overpriced. Do NOT list a base-price purchase as "mostOverpaid". If no player was bid on beyond their base price (or all were bought at base price), set mostOverpaid.player to "None", mostOverpaid.teamId to "", and write in mostOverpaid.reason: "No overpaying occurred—all players were secured strictly at their base price."

DEPTH & RICHNESS (this is a detailed scouting report — explain, don't just label):
- xFactor: 3-4 detailed sentences. Name the ONE player or matchup that could swing games AND explain WHY (their role, the situations they win, the tactical edge). Never a bare name.
- strength: 3-4 specific sentences naming the actual players and what they bring.
- weakness: ALWAYS give a genuine one — never "None". Even an elite unit has a real caveat: over-reliance on one star, overseas-slot crunch, injury/form risk, thin backup, conditions it struggles in, or ego/rotation management. Be honest and specific.
- gradeReason, groundFit.suitability, budgetAnalysis.verdict: make them analytical, detailed, and specific to this squad's actual players.

LENGTH LIMITS (be thorough, detailed, and professional — do NOT exceed these):
- Every prose string (verdict, strength, weakness, suitability, gradeReason, etc.): write 4-5 rich, detailed sentences containing deep, analytical, cricket-expert reasoning (approx. 20% more elaborate than before).
- bestBuys, worstBuys: at most 3 each.
- winningFactors, riskFactors: at most 3 each. Each item MUST be a detailed, descriptive sentence explaining the underlying cricketing reasoning (do not use short bullet points like "Bumrah's skills", write a full sentence like "Jasprit Bumrah's elite death-bowling capabilities give the team a massive advantage in close finishes").
- keyPlayers: at most 3 names each.
- predictedXI: exactly 11 names (or fewer only if the squad is smaller).
- Use "Rs" for all currency in your text (e.g. "Rs 2.00 Cr"). Never use the ₹ symbol or unicode escapes.
- No filler, no repetition.`;
}

async function callAI(env, prompt, responseSchema) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${env.GEMINI_API_KEY}`;
  let res;
  try {
    res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
          temperature: 0.6,
          // Covers thinking + visible output COMBINED (Gemini counts both here).
          // A full 7-team room at thinkingLevel:high needs ~35-45K, so 16K would
          // truncate it (MAX_TOKENS). 65536 gives ample headroom; Gemini bills
          // ACTUAL tokens used, not this ceiling, so a high cap costs nothing.
          maxOutputTokens: 65536,
          thinkingConfig: { thinkingLevel: 'medium' },
        },
      }),
    });
  } catch (err) {
    throw new Error(`Gemini request failed to send: ${String(err?.message || err)}`);
  }

  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Gemini API ${res.status}: ${detail.slice(0, 500)}`);
  }

  const data = await res.json();
  const finish = data?.candidates?.[0]?.finishReason;
  if (finish && finish !== 'STOP') {
    // MAX_TOKENS etc. — the JSON is almost certainly truncated and unparseable.
    throw new Error(`Gemini stopped early (finishReason=${finish}); output likely truncated.`);
  }
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) throw new Error('Gemini returned no text content');

  const u = data?.usageMetadata || {};
  const usage = {
    inputTokens: u.promptTokenCount ?? null,
    outputTokens: u.candidatesTokenCount ?? null,
    // Hidden reasoning tokens (thinkingLevel). Counted in total but not output.
    thinkingTokens: u.thoughtsTokenCount ?? null,
    totalTokens: u.totalTokenCount ?? null,
  };
  console.log(
    `[Gemini] model=${GEMINI_MODEL} input=${usage.inputTokens} output=${usage.outputTokens} thinking=${usage.thinkingTokens} total=${usage.totalTokens}`
  );

  const resultJson = text.trim().replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  return { resultJson, usage };
}

// ---------------------------------------------------------------------------
// Google OAuth (service-account JWT) + Firestore REST write
// ---------------------------------------------------------------------------

function base64url(input) {
  let str;
  if (input instanceof ArrayBuffer) {
    const bytes = new Uint8Array(input);
    let bin = '';
    for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    str = btoa(bin);
  } else {
    str = btoa(input);
  }
  return str.replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

/** Load the service account's PEM private key into a CryptoKey for RS256 signing. */
async function importPrivateKey(pem) {
  const body = pem
    .replace(/-----BEGIN PRIVATE KEY-----/, '')
    .replace(/-----END PRIVATE KEY-----/, '')
    .replace(/\s+/g, '');
  const der = Uint8Array.from(atob(body), (c) => c.charCodeAt(0));
  return crypto.subtle.importKey(
    'pkcs8',
    der.buffer,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign']
  );
}

/** Sign a JWT with the service account key and exchange it for a 1-hour token. */
async function getAccessToken(sa) {
  const now = Math.floor(Date.now() / 1000);
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: FIRESTORE_SCOPE,
      aud: TOKEN_URL,
      iat: now,
      exp: now + 3600,
    })
  );
  const signingInput = `${header}.${claim}`;
  const key = await importPrivateKey(sa.private_key);
  const sig = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput)
  );
  const jwt = `${signingInput}.${base64url(sig)}`;

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt,
    }),
  });
  if (!res.ok) {
    throw new Error(`Token exchange failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
  return (await res.json()).access_token;
}

/** Overwrite analyses/{spaceId} with the given fields (Firestore REST PATCH). */
async function writeAnalysisDoc(sa, token, spaceId, fields) {
  const url = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/analyses/${spaceId}`;
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  });
  if (!res.ok) {
    throw new Error(`Firestore write failed ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

function statusFields({ status, resultJson, requestedBy, error }) {
  const fields = {
    status: { stringValue: status },
    updatedAt: { timestampValue: new Date().toISOString() },
  };
  if (resultJson !== undefined) fields.resultJson = { stringValue: resultJson };
  if (requestedBy !== undefined) fields.requestedBy = { stringValue: requestedBy };
  if (error !== undefined) fields.error = { stringValue: error };
  return fields;
}

// ---------------------------------------------------------------------------
// Caller authentication — verify the Firebase ID token the browser sends
// ---------------------------------------------------------------------------

const JWK_URL =
  'https://www.googleapis.com/robot/v1/metadata/jwk/securetoken@system.gserviceaccount.com';

// Firebase's public signing keys rotate slowly; cache them in the isolate.
let _jwkCache = { keys: null, exp: 0 };

async function getFirebaseJwks() {
  const now = Date.now();
  if (_jwkCache.keys && now < _jwkCache.exp) return _jwkCache.keys;
  const res = await fetch(JWK_URL);
  if (!res.ok) throw new Error(`Failed to fetch Firebase public keys (${res.status})`);
  const data = await res.json();
  const cc = res.headers.get('cache-control') || '';
  const m = cc.match(/max-age=(\d+)/);
  const ttl = m ? parseInt(m[1], 10) * 1000 : 3600_000;
  _jwkCache = { keys: data.keys || [], exp: now + ttl };
  return _jwkCache.keys;
}

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}

/** Verify a Firebase ID token's signature + claims. Returns the uid, or throws. */
async function verifyFirebaseToken(idToken, projectId) {
  const parts = idToken.split('.');
  if (parts.length !== 3) throw new Error('Malformed ID token');

  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  if (header.alg !== 'RS256') throw new Error('Unexpected token algorithm');

  const jwks = await getFirebaseJwks();
  const jwk = jwks.find((k) => k.kid === header.kid);
  if (!jwk) throw new Error('No matching signing key for token');

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: 'RSA', n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const valid = await crypto.subtle.verify(
    'RSASSA-PKCS1-v1_5',
    key,
    b64urlToBytes(parts[2]),
    new TextEncoder().encode(`${parts[0]}.${parts[1]}`)
  );
  if (!valid) throw new Error('Bad token signature');

  const claims = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  const now = Math.floor(Date.now() / 1000);
  if (claims.exp <= now) throw new Error('Token expired');
  if (claims.iat > now + 300) throw new Error('Token issued in the future');
  if (claims.aud !== projectId) throw new Error('Token audience mismatch');
  if (claims.iss !== `https://securetoken.google.com/${projectId}`) {
    throw new Error('Token issuer mismatch');
  }
  if (!claims.sub) throw new Error('Token missing subject');
  return claims.sub; // the user's uid
}

/** Read spaces/{spaceId} and return its createdBy uid, or null if the doc is missing. */
async function getSpaceOwner(sa, token, spaceId) {
  const url = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/spaces/${spaceId}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to read space (${res.status})`);
  const doc = await res.json();
  return doc?.fields?.createdBy?.stringValue || null;
}

/** Read analyses/{spaceId}.status, or null if the doc doesn't exist yet. */
async function getAnalysisStatus(sa, token, spaceId) {
  const url = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents/analyses/${spaceId}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Failed to read analysis doc (${res.status})`);
  const doc = await res.json();
  return doc?.fields?.status?.stringValue || null;
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------

export default {
  async fetch(request, env) {
    const origin = resolveAllowedOrigin(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    if (request.method !== 'POST' || url.pathname !== '/analyze') {
      return json({ error: 'Not found. Use POST /analyze.' }, 404, origin);
    }
    if (!env.GEMINI_API_KEY || !env.FIREBASE_SERVICE_ACCOUNT) {
      return json({ error: 'Server not configured (missing secrets).' }, 500, origin);
    }

    let sa;
    try {
      sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
    } catch {
      return json({ error: 'FIREBASE_SERVICE_ACCOUNT is not valid JSON.' }, 500, origin);
    }

    // --- Authenticate the caller: a valid Firebase ID token is required ---
    const authz = request.headers.get('Authorization') || '';
    const idToken = authz.startsWith('Bearer ') ? authz.slice(7).trim() : '';
    if (!idToken) {
      return json({ error: 'Missing Authorization bearer token.' }, 401, origin);
    }
    let uid;
    try {
      uid = await verifyFirebaseToken(idToken, sa.project_id);
    } catch (e) {
      return json({ error: `Auth failed: ${String(e?.message || e)}` }, 401, origin);
    }

    let payload;
    try {
      payload = await request.json();
    } catch {
      return json({ error: 'Invalid JSON body.' }, 400, origin);
    }
    if (!payload?.spaceId || !payload?.teams?.length) {
      return json({ error: 'Payload needs "spaceId" and a non-empty "teams" array.' }, 400, origin);
    }
    const spaceId = payload.spaceId;

    // Server-side Google token — for reading the space and writing the result.
    let accessToken;
    try {
      accessToken = await getAccessToken(sa);
    } catch (e) {
      return json({ error: `Server auth error: ${String(e?.message || e)}` }, 500, origin);
    }

    // --- Authorize: only the space's host may generate its analysis ---
    let owner;
    try {
      owner = await getSpaceOwner(sa, accessToken, spaceId);
    } catch (e) {
      return json({ error: `Could not verify space: ${String(e?.message || e)}` }, 502, origin);
    }
    if (owner === null) {
      return json({ error: 'Space not found.' }, 404, origin);
    }
    if (owner !== uid) {
      return json({ error: 'Only the host can generate this analysis.' }, 403, origin);
    }

    // --- One-shot lock: once a report is "done", block regenerate in prod.
    // Set ALLOW_REGENERATE = "true" in wrangler.toml [vars] while testing.
    const isLocalDev = new URL(request.url).hostname === 'localhost' || new URL(request.url).hostname === '127.0.0.1';
    if (env.ALLOW_REGENERATE !== 'true' && !isLocalDev) {
      let existingStatus;
      try {
        existingStatus = await getAnalysisStatus(sa, accessToken, spaceId);
      } catch (e) {
        return json({ error: `Could not check existing analysis: ${String(e?.message || e)}` }, 502, origin);
      }
      if (existingStatus === 'done') {
        return json({ error: 'Analysis already generated for this space.' }, 409, origin);
      }
    }

    try {
      // 1) Mark pending so all viewers see a spinner immediately.
      await writeAnalysisDoc(sa, accessToken, spaceId, statusFields({ status: 'pending', requestedBy: uid }));

      // 2) Generate (structure requested via json_schema).
      const prompt = buildPrompt(payload);
      const teamIds = payload.teams.map((t) => t.teamId);
      const schema = buildResponseSchema(teamIds);
      const { resultJson, usage } = await callAI(env, prompt, schema);

      // 3) Validate: must parse, and must include every team we sent.
      let parsed;
      try {
        parsed = JSON.parse(resultJson);
      } catch (e) {
        throw new Error(`Model output was not valid JSON: ${String(e?.message || e)}`);
      }

      // Convert "None" teamId highlights to empty string for clean UI rendering
      if (parsed?.auctionOverview) {
        if (parsed.auctionOverview.stealOfAuction?.teamId === 'None') {
          parsed.auctionOverview.stealOfAuction.teamId = '';
        }
        if (parsed.auctionOverview.mostOverpaid?.teamId === 'None') {
          parsed.auctionOverview.mostOverpaid.teamId = '';
        }
      }

      // Self-correct returned teamIds (fixing casing, spaces, full names, or manager names from the LLM)
      if (parsed?.teams) {
        const matchedPayloadIds = new Set();
        
        for (const t of parsed.teams) {
          const tIdNormalized = (t.teamId || '').trim().toUpperCase();
          const tNameNormalized = (t.teamName || '').trim().toUpperCase();
          const tManagerNormalized = (t.managerName || '').trim().toUpperCase();

          // Find the corresponding team from the payload
          const matchedTeam = payload.teams.find((pt) => {
            if (matchedPayloadIds.has(pt.teamId)) return false;
            
            const ptId = pt.teamId.trim().toUpperCase();
            const ptName = pt.teamName.trim().toUpperCase();
            const ptManager = pt.managerName.trim().toUpperCase();

            // Match 1: Exact or case-insensitive ID match
            if (tIdNormalized === ptId) return true;

            // Match 2: ID was set to the full team name, or teamNames match
            if (tIdNormalized === ptName || tNameNormalized === ptName) return true;

            // Match 3: Match by manager name
            if (tManagerNormalized && ptManager && (tManagerNormalized.includes(ptManager) || ptManager.includes(tManagerNormalized))) return true;

            return false;
          });

          if (matchedTeam) {
            t.teamId = matchedTeam.teamId;
            matchedPayloadIds.add(matchedTeam.teamId);
          }
        }

        // Positional fallback: if the counts match but we still have missing/invalid IDs, map them positionally
        const returnedSet = new Set(parsed.teams.map((t) => t.teamId));
        const stillMissing = payload.teams.map((t) => t.teamId).filter((id) => !returnedSet.has(id));
        if (stillMissing.length > 0 && parsed.teams.length === payload.teams.length) {
          console.log(`[Self-Correct] Positional fallback: remapping unmatched teams positionally`);
          parsed.teams.forEach((t, i) => {
            t.teamId = payload.teams[i].teamId;
          });
        }
      }

      const returned = new Set((parsed?.teams || []).map((t) => t.teamId));
      const expected = payload.teams.map((t) => t.teamId);
      const missing = expected.filter((id) => !returned.has(id));
      if (missing.length) {
        throw new Error(`Model omitted team(s): ${missing.join(', ')}. Not storing partial report.`);
      }

      // 3b) Content integrity: verify player names in the analysis actually
      //     belong to that team's squad. Catches swapped reports (e.g. CSK's
      //     analysis accidentally written under MI's teamId).
      for (const t of parsed.teams) {
        const payloadTeam = payload.teams.find((pt) => pt.teamId === t.teamId);
        if (!payloadTeam || !payloadTeam.squad?.length) continue;

        // Build a set of normalised player last-names from this team's actual squad
        const squadNames = new Set(
          payloadTeam.squad.map((p) => p.name.trim().split(' ').pop().toUpperCase())
        );

        // Collect player names the model mentioned in bestBuys, worstBuys, predictedXI
        const mentioned = [
          ...(t.bestBuys || []).map((b) => b.player),
          ...(t.worstBuys || []).map((b) => b.player),
          ...(t.predictedXI || []),
        ];

        if (mentioned.length === 0) continue;

        // Check how many mentioned players match this team's actual squad
        let matched = 0;
        for (const name of mentioned) {
          const parts = name.trim().split(' ');
          const hit = parts.some((w) => squadNames.has(w.toUpperCase()));
          if (hit) matched++;
        }

        const matchRate = matched / mentioned.length;
        console.log(`[Integrity] ${t.teamId}: ${matched}/${mentioned.length} mentioned players matched squad (${(matchRate * 100).toFixed(0)}%)`);

        // If less than 50% of mentioned players are from this team's squad,
        // the report is almost certainly swapped with another team's.
        if (matchRate < 0.5) {
          throw new Error(
            `Content integrity failed for ${t.teamId}: only ${(matchRate * 100).toFixed(0)}% of mentioned players belong to this squad.`
          );
        }
      }

      // 4) Store the finished report.
      await writeAnalysisDoc(
        sa,
        accessToken,
        spaceId,
        statusFields({ status: 'done', resultJson, requestedBy: uid })
      );

      return json({ ok: true, usage }, 200, origin);
    } catch (err) {
      const message = String(err?.message || err);
      // Best-effort: record the failure so the UI shows an error instead of
      // spinning forever. Swallow any secondary write error.
      try {
        await writeAnalysisDoc(sa, accessToken, spaceId, statusFields({ status: 'error', error: message }));
      } catch {}
      return json({ error: message }, 502, origin);
    }
  },
};
