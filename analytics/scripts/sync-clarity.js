// Manual one-off Clarity snapshot for all sites: npm run sync-clarity
// Like the admin's "Sync Clarity" button, it works at any time of day;
// outside the window just after midnight a day it fills is the last 24
// hours and is marked approximate (see syncSite in lib/clarity.js).
import { syncAllClarity } from '../lib/scheduler.js';
const { synced, approximate } = await syncAllClarity({ force: true });
console.log(`Done: ${synced} site(s) snapshotted${approximate ? ' (last 24 hours, marked approximate)' : ''}.`);
process.exit(0);
