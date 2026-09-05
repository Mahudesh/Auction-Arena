/**
 * add-previous-team.js
 *
 * Reads IPL_Auction_Merged_Players_with_2025_Team.xlsx from ~/Downloads,
 * maps the "2025 IPL Team" column onto every player in public/data/players.json,
 * and writes the enriched JSON back in place.
 *
 * Rules:
 *  - Match by full name (case-insensitive, whitespace-normalized)
 *  - Excel has 4 duplicate names; for those, prefer any non-"Not Available" team
 *  - "Not Available" or blank → previousTeamId = null (RTM not applicable)
 *  - Valid teams: CSK, DC, GT, KKR, LSG, MI, PBKS, RCB, RR, SRH
 *
 * Run: node scripts/add-previous-team.js
 */

const xlsx = require('xlsx');
const fs   = require('fs');
const path = require('path');

const EXCEL_PATH   = path.join(process.env.HOME, 'Downloads', 'IPL_Auction_Merged_Players_with_2025_Team.xlsx');
const PLAYERS_PATH = path.join(__dirname, '..', 'public', 'data', 'players.json');

const VALID_TEAMS = new Set(['CSK','DC','GT','KKR','LSG','MI','PBKS','RCB','RR','SRH']);

const normalize = s => (s || '').toString().toLowerCase().replace(/\s+/g, ' ').trim();

// ── 1. Read Excel ──────────────────────────────────────────────────────────────
const wb   = xlsx.readFile(EXCEL_PATH);
const ws   = wb.Sheets[wb.SheetNames[0]];
const rows = xlsx.utils.sheet_to_json(ws, { header: 1 });

const TEAM_COL = 21; // "2025 IPL Team" – verified from header scan

// Build name → previousTeamId map
// For duplicates: keep real team over null/Not Available
const excelMap = new Map(); // normalizedName → previousTeamId | null

for (let i = 1; i < rows.length; i++) {
  const row   = rows[i];
  const fname = (row[3] || '').toString().trim();
  const sname = (row[4] || '').toString().trim();
  const full  = [fname, sname].filter(Boolean).join(' ').trim();
  if (!full) continue;

  const key    = normalize(full);
  const raw    = (row[TEAM_COL] || '').toString().trim();
  const teamId = VALID_TEAMS.has(raw) ? raw : null;

  // Prefer a real team over null when duplicates exist
  const existing = excelMap.get(key);
  if (existing === undefined || (!existing && teamId)) {
    excelMap.set(key, teamId);
  }
}

// ── 2. Read players.json ───────────────────────────────────────────────────────
const players = JSON.parse(fs.readFileSync(PLAYERS_PATH, 'utf8'));

// ── 3. Enrich each player ─────────────────────────────────────────────────────
let withTeam = 0, withoutTeam = 0, notFoundInExcel = [];

for (const p of players) {
  const key = normalize(p.name);

  if (excelMap.has(key)) {
    p.previousTeamId = excelMap.get(key); // null if "Not Available"
    p.rtmBought      = false;             // initialise RTM flag
    if (p.previousTeamId) withTeam++;
    else withoutTeam++;
  } else {
    // Guard – should not occur based on our pre-run validation
    p.previousTeamId = null;
    p.rtmBought      = false;
    notFoundInExcel.push(p.name);
    withoutTeam++;
  }
}

// ── 4. Write back ─────────────────────────────────────────────────────────────
fs.writeFileSync(PLAYERS_PATH, JSON.stringify(players, null, 2), 'utf8');

// ── 5. Report ─────────────────────────────────────────────────────────────────
console.log('\n✅  players.json enriched successfully');
console.log(`   Total players          : ${players.length}`);
console.log(`   With previousTeamId    : ${withTeam}`);
console.log(`   Without previousTeamId : ${withoutTeam}  (RTM not applicable → null)`);
if (notFoundInExcel.length) {
  console.log(`\n⚠️  Players NOT found in Excel (${notFoundInExcel.length}):`);
  notFoundInExcel.forEach(n => console.log('    -', n));
}
console.log('\n📋  Previous-team distribution:');
const dist = {};
for (const p of players) {
  const t = p.previousTeamId || '(none)';
  dist[t] = (dist[t] || 0) + 1;
}
Object.entries(dist).sort().forEach(([t, c]) => console.log(`   ${t.padEnd(14)} : ${c}`));
