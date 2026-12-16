// One-time self-setup ("ops sweep"), run on boot on the production host —
// where this app has full internet and all credentials in its settings DB.
// It finishes the remaining rollout with no human involvement:
//
//   1. Search Console: DNS-verify every client domain (TXT record via the
//      Hostinger API, then Google Site Verification), unlocking months of
//      retroactive search data, and point each site at sc-domain:…
//   2. Load client contact emails (extracted from NBM's own client
//      correspondence) into sites that have none.
//   3. Make sure every active site is on a monthly schedule, and leave
//      past-due schedules past-due so the scheduler sends the June reports
//      on its next hourly tick.
//   4. Email Norton a full summary of everything it did.
//
// Guarded by a settings flag; unverified domains are retried on later boots.
//
// The code lives in lib/ops/, one file per job. Everything the rest of the
// app uses is passed on from here, so imports of './ops.js' are unchanged.
export { hostingerWebsiteInventory } from './ops/shared.js';
export { expireInjectorCrons, rotateInjectToken, verifyPendingInjections, runInjectionTest, runInjectionRollout, reconcileRolloutCrons, retrofitTags } from './ops/injection.js';
export { applyStrategicKeywords, loadClientContacts, startMonitoringWhenLive, sendTrackingCodeWhenReady, sendButtonCatchUp } from './ops/sites.js';
export { weeklyRankingsSetup, deriveTargetKeywords } from './ops/weekly-setup.js';
export { fixDuplicateFathomIds, healGa4MeasurementIds, healGa4Properties, healGscProperties, managedGscDiagnosis } from './ops/heal.js';
export { runOpsSweep, scheduleOpsSweep } from './ops/sweep.js';
