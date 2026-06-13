const XLSX = require('xlsx');
const path = require('path');

const filePath = '/Users/mahudesh/Downloads/IPL_Auction_Merged_Players.xlsx';
console.log('Reading file:', filePath);
const workbook = XLSX.readFile(filePath);
const sheetName = workbook.SheetNames[0];
const sheet = workbook.Sheets[sheetName];
const data = XLSX.utils.sheet_to_json(sheet);

console.log('Total players:', data.length);
if (data.length > 0) {
  console.log('Headers:', Object.keys(data[0]));
  console.log('Sample row:', data[0]);
  console.log('Sample row 2:', data[1]);
  
  // Let's count unique values of '2025 Set' column if it exists
  const setCounts = {};
  const specialties = new Set();
  const countries = new Set();
  const caps = new Set();
  
  data.forEach(row => {
    const s = row['2025 Set'];
    if (s) {
      setCounts[s] = (setCounts[s] || 0) + 1;
    }
    if (row['Specialism']) specialties.add(row['Specialism']);
    if (row['Country']) countries.add(row['Country']);
    if (row['C/U/A']) caps.add(row['C/U/A']);
  });
  
  console.log('Player count by Set:', setCounts);
  console.log('Unique Specialisms:', Array.from(specialties));
  console.log('Unique Countries (sample):', Array.from(countries).slice(0, 10));
  console.log('Unique Capped/Uncapped Statuses:', Array.from(caps));
} else {
  console.log('No data found in sheet.');
}
