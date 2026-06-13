const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const crypto = require('crypto');

function generateUUID() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    const r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

const CATEGORY_ORDER = ['BA', 'AL', 'WK', 'FA', 'SP', 'UBA', 'UAL', 'UWK', 'UFA', 'USP'];

function parseSet(s) {
  const match = s.match(/^([A-Za-z]+)(\d+)$/);
  if (!match) return { prefix: s, num: 999 };
  return { prefix: match[1], num: parseInt(match[2], 10) };
}

function compareSets(s1, s2) {
  const p1 = parseSet(s1);
  const p2 = parseSet(s2);

  const isM1 = p1.prefix === 'M';
  const isM2 = p2.prefix === 'M';

  if (isM1 && !isM2) return -1;
  if (!isM1 && isM2) return 1;
  if (isM1 && isM2) {
    return p1.num - p2.num;
  }

  if (p1.num !== p2.num) {
    return p1.num - p2.num;
  }

  const idx1 = CATEGORY_ORDER.indexOf(p1.prefix);
  const idx2 = CATEGORY_ORDER.indexOf(p2.prefix);
  const val1 = idx1 === -1 ? 999 : idx1;
  const val2 = idx2 === -1 ? 999 : idx2;

  return val1 - val2;
}

function getSetLabel(setCode) {
  const p = parseSet(setCode);
  if (p.prefix === 'M') {
    return `Marquee Set ${p.num}`;
  }
  const labels = {
    'BA': 'Batter Set',
    'AL': 'All-Rounder Set',
    'WK': 'Wicketkeeper Set',
    'FA': 'Fast Bowler Set',
    'SP': 'Spin Bowler Set',
    'UBA': 'Uncapped Batter Set',
    'UAL': 'Uncapped All-Rounder Set',
    'UWK': 'Uncapped Wicketkeeper Set',
    'UFA': 'Uncapped Fast Bowler Set',
    'USP': 'Uncapped Spin Bowler Set'
  };
  const base = labels[p.prefix] || `${p.prefix} Set`;
  return `${base} ${p.num}`;
}

async function fetchPlayerData(playerName) {
  const url = `https://www.cricbuzz.com/api/player-search/${encodeURIComponent(playerName)}`;
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/115.0.0.0 Safari/537.36'
      }
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const data = await response.json();
    if (data.player && data.player.length > 0) {
      return data.player[0];
    }
    throw new Error('No player found in search results');
  } catch (error) {
    console.error(`⚠️ Error searching for ${playerName}:`, error.message);
    return null;
  }
}

async function run() {
  const excelPath = '/Users/mahudesh/Downloads/IPL_Auction_Merged_Players.xlsx';
  console.log(`Reading Excel file: ${excelPath}`);
  const workbook = XLSX.readFile(excelPath);
  const sheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  const rows = XLSX.utils.sheet_to_json(sheet);

  console.log(`Found ${rows.length} players in Excel.`);
  const results = [];
  let fetchedCount = 0;
  let fallbackCount = 0;

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const firstName = row['First Name'] ? String(row['First Name']).trim() : '';
    const surname = row['Surname'] ? String(row['Surname']).trim() : '';
    const name = [firstName, surname].filter(Boolean).join(' ');

    if (!name) continue;

    const setCode = row['2025 Set'] ? String(row['2025 Set']).trim() : 'Other';
    const rawRole = row['Specialism'] ? String(row['Specialism']).trim() : 'BATTER';
    
    // Map Specialism
    let role = 'Batsman';
    const spec = rawRole.toUpperCase();
    if (spec.includes('BATTER') || spec.includes('BATSMAN')) role = 'Batsman';
    else if (spec.includes('WICKETKEEPER') || spec.includes('WK')) role = 'Wicketkeeper';
    else if (spec.includes('ALL-ROUNDER') || spec.includes('ALLROUNDER')) role = 'All-Rounder';
    else if (spec.includes('BOWLER')) role = 'Bowler';

    const nationality = row['Country'] ? String(row['Country']).trim() : 'India';
    const basePrice = row['Reserve Price Rs\r\nLakh'] ? parseInt(row['Reserve Price Rs\r\nLakh'], 10) : 20;
    const cappedStatus = row['C/U/A'] ? String(row['C/U/A']).trim() : 'Capped';

    let photoUrl = `https://cdn.pixabay.com/photo/2015/10/05/22/37/blank-profile-picture-973460_960_720.png`; // default fallback

    console.log(`[${i + 1}/${rows.length}] Searching Cricbuzz for player: ${name}...`);
    const apiData = await fetchPlayerData(name);
    if (apiData && apiData.faceImageId) {
      photoUrl = `https://static.cricbuzz.com/a/img/v1/i1/c${apiData.faceImageId}/i.jpg?d=low&p=gthumb`;
      fetchedCount++;
      console.log(`✅ Photo found for ${name}`);
    } else {
      console.log(`⚠️ Using fallback silhouette for ${name}`);
      fallbackCount++;
    }

    // Be gentle to Cricbuzz
    await new Promise(resolve => setTimeout(resolve, 150));

    results.push({
      id: generateUUID(),
      name,
      role,
      nationality,
      basePrice,
      photoUrl,
      status: 'UNBIDDEN',
      soldPrice: 0,
      soldTo: null,
      soldToName: null,
      set: setCode,
      setName: getSetLabel(setCode),
      cappedStatus
    });
  }

  // Sort players by set
  console.log('Sorting players by set order...');
  results.sort((a, b) => {
    const setCompare = compareSets(a.set, b.set);
    if (setCompare !== 0) return setCompare;
    // Keep original sheet order as fallback within a set
    return 0;
  });

  const outputDir = path.join(__dirname, '..', 'public', 'data');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = path.join(outputDir, 'players.json');
  fs.writeFileSync(outputPath, JSON.stringify(results, null, 2), 'utf8');

  console.log(`\n🎉 Success! Seeding file saved to: ${outputPath}`);
  console.log(`Total players processed: ${results.length}`);
  console.log(`Photo fetched from Cricbuzz: ${fetchedCount} players`);
  console.log(`Fallback silhouette used: ${fallbackCount} players`);
}

run();
