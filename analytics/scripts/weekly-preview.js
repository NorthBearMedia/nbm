// Render a weekly rankings PDF from a saved data file, without Google or
// the database: node scripts/weekly-preview.js data.json out.pdf
import { readFileSync, writeFileSync } from 'fs';
import { generateWeeklyRankingsPdf } from '../lib/weekly-rankings.js';

const [, , input, output = 'weekly-preview.pdf'] = process.argv;
if (!input) { console.error('Usage: node scripts/weekly-preview.js <data.json> [out.pdf]'); process.exit(1); }
const pdf = await generateWeeklyRankingsPdf(JSON.parse(readFileSync(input, 'utf8')));
writeFileSync(output, pdf);
console.log(`Wrote ${output} (${pdf.length} bytes)`);
