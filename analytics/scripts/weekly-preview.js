// Draws a weekly Google rankings page from a saved data file, with no
// Google or Fathom calls: node scripts/weekly-preview.js data.json [out.pdf]
// The data file is what gatherWeeklyRankings() returns, saved as JSON.
import { readFileSync, writeFileSync } from 'fs';
import { generateWeeklyPdf } from '../lib/weekly-pdf.js';

const [, , input, output = 'weekly-preview.pdf'] = process.argv;
if (!input) { console.error('Usage: node scripts/weekly-preview.js <data.json> [out.pdf]'); process.exit(1); }
const pdf = await generateWeeklyPdf(JSON.parse(readFileSync(input, 'utf8')));
writeFileSync(output, pdf);
console.log(`Wrote ${output} (${pdf.length} bytes)`);
process.exit(0);
