const fs = require('fs');
const path = require('path');

// 50 Top IPL superstars (Simplified to Name, Role, Base Price)
const playersToScrape = [
  // --- BATSMEN ---
  { name: 'Virat Kohli', role: 'Batsman', basePrice: 200 },
  { name: 'Rohit Sharma', role: 'Batsman', basePrice: 200 },
  { name: 'Suryakumar Yadav', role: 'Batsman', basePrice: 200 },
  { name: 'Shubman Gill', role: 'Batsman', basePrice: 200 },
  { name: 'Yashasvi Jaiswal', role: 'Batsman', basePrice: 200 },
  { name: 'Ruturaj Gaikwad', role: 'Batsman', basePrice: 200 },
  { name: 'Shreyas Iyer', role: 'Batsman', basePrice: 200 },
  { name: 'Travis Head', role: 'Batsman', basePrice: 200 },
  { name: 'Rinku Singh', role: 'Batsman', basePrice: 100 },
  { name: 'Rajat Patidar', role: 'Batsman', basePrice: 150 },
  { name: 'Riyan Parag', role: 'Batsman', basePrice: 150 },
  { name: 'David Warner', role: 'Batsman', basePrice: 200 },
  { name: 'Faf du Plessis', role: 'Batsman', basePrice: 200 },

  // --- WICKETKEEPERS ---
  { name: 'MS Dhoni', role: 'Wicketkeeper', basePrice: 200 },
  { name: 'Rishabh Pant', role: 'Wicketkeeper', basePrice: 200 },
  { name: 'KL Rahul', role: 'Wicketkeeper', basePrice: 200 },
  { name: 'Sanju Samson', role: 'Wicketkeeper', basePrice: 200 },
  { name: 'Ishan Kishan', role: 'Wicketkeeper', basePrice: 150 },
  { name: 'Heinrich Klaasen', role: 'Wicketkeeper', basePrice: 200 },
  { name: 'Jos Buttler', role: 'Wicketkeeper', basePrice: 200 },
  { name: 'Quinton de Kock', role: 'Wicketkeeper', basePrice: 150 },
  { name: 'Phil Salt', role: 'Wicketkeeper', basePrice: 150 },
  { name: 'Nicholas Pooran', role: 'Wicketkeeper', basePrice: 200 },

  // --- ALL-ROUNDERS ---
  { name: 'Hardik Pandya', role: 'All-Rounder', basePrice: 200 },
  { name: 'Ravindra Jadeja', role: 'All-Rounder', basePrice: 200 },
  { name: 'Axar Patel', role: 'All-Rounder', basePrice: 200 },
  { name: 'Abhishek Sharma', role: 'All-Rounder', basePrice: 150 },
  { name: 'Shivam Dube', role: 'All-Rounder', basePrice: 150 },
  { name: 'Nitish Kumar Reddy', role: 'All-Rounder', basePrice: 100 },
  { name: 'Pat Cummins', role: 'All-Rounder', basePrice: 200 },
  { name: 'Glenn Maxwell', role: 'All-Rounder', basePrice: 150 },
  { name: 'Sunil Narine', role: 'All-Rounder', basePrice: 200 },
  { name: 'Andre Russell', role: 'All-Rounder', basePrice: 200 },
  { name: 'Marcus Stoinis', role: 'All-Rounder', basePrice: 150 },
  { name: 'Liam Livingstone', role: 'All-Rounder', basePrice: 150 },
  { name: 'Sam Curran', role: 'All-Rounder', basePrice: 150 },

  // --- BOWLERS ---
  { name: 'Jasprit Bumrah', role: 'Bowler', basePrice: 200 },
  { name: 'Mohammed Siraj', role: 'Bowler', basePrice: 200 },
  { name: 'Mohammed Shami', role: 'Bowler', basePrice: 200 },
  { name: 'Arshdeep Singh', role: 'Bowler', basePrice: 150 },
  { name: 'Yuzvendra Chahal', role: 'Bowler', basePrice: 150 },
  { name: 'Kuldeep Yadav', role: 'Bowler', basePrice: 150 },
  { name: 'Ravi Bishnoi', role: 'Bowler', basePrice: 100 },
  { name: 'Harshit Rana', role: 'Bowler', basePrice: 100 },
  { name: 'Sandeep Sharma', role: 'Bowler', basePrice: 100 },
  { name: 'Mitchell Starc', role: 'Bowler', basePrice: 200 },
  { name: 'Rashid Khan', role: 'Bowler', basePrice: 200 },
  { name: 'Matheesha Pathirana', role: 'Bowler', basePrice: 150 },
  { name: 'Trent Boult', role: 'Bowler', basePrice: 200 },
  { name: 'Kagiso Rabada', role: 'Bowler', basePrice: 200 }
];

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
  console.log('🏏 Starting Simplified Cricbuzz Search API Scraper for 50 players...');
  const results = [];

  for (let i = 0; i < playersToScrape.length; i++) {
    const p = playersToScrape[i];
    console.log(`[${i + 1}/${playersToScrape.length}] Fetching data for ${p.name}...`);

    const apiData = await fetchPlayerData(p.name);
    let photoUrl = `https://images.unsplash.com/photo-1531427186611-ecfd6d936c79?w=150&h=150&fit=crop`; // default fallback

    if (apiData && apiData.faceImageId) {
      photoUrl = `https://static.cricbuzz.com/a/img/v1/i1/c${apiData.faceImageId}/i.jpg?d=low&p=gthumb`;
    } else {
      console.log(`⚠️ Using fallback image for ${p.name}`);
    }

    results.push({
      id: p.name.toLowerCase().replace(/\s+/g, '_'),
      name: p.name,
      role: p.role,
      nationality: apiData && apiData.teamName ? apiData.teamName : 'India',
      basePrice: p.basePrice,
      photoUrl: photoUrl,
      status: 'UNSOLD',
      soldPrice: 0,
      soldTo: null
    });

    // Short delay to avoid rate limiting
    await new Promise(resolve => setTimeout(resolve, 300));
  }

  // Ensure output directory exists
  const outputDir = path.join(__dirname, '..', 'public', 'data');
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  const outputPath = path.join(outputDir, 'players.json');
  fs.writeFileSync(outputPath, JSON.stringify(results, null, 2), 'utf8');
  console.log(`\n🎉 Success! Simplified seeding file saved to: ${outputPath}`);
  console.log(`👉 Load it in Angular at: http://localhost:4200/data/players.json`);
}

run();
