// The fixed tables the ops jobs work from: client emails, tag ids, key searches, managed sites.
// Part of the ops sweep (see lib/ops.js for the overview).


// Client contacts, keyed by domain — recovered from NBM's own client
// correspondence, confirmed correct by the owner, and armed on the owner's
// explicit instruction ("send to the client, I don't want to have to do
// anything else except confirm it is working", 2 Jul 2026). Only ever
// fills BLANK contact fields — manual edits in the app always win.
// What each business actually IS, in a line — fed to the report writer so
// its recommendations are about what the client sells, not guessed from URL
// slugs. Loaded into a BLANK "About this business" field only; anything the
// owner types there is never overwritten. Facts only, from public sources.
export const BUSINESS_ABOUT = {
  'steadplan.co.uk': 'Commercial vehicle dealership across the north of England: authorised MAN dealer (new and used truck and van sales, leasing, servicing and repairs with genuine parts) and official Ford van converter, including custom seating.',
};

export const CLIENT_EMAILS = {
  'williscooper.com': 'emma@williscooper.com',
  'active-personnel.co.uk': 'Ashley@active-personnel.co.uk',
  'iwpg.co.uk': 'nicholaswestray@iwpg.co.uk',
  'caringplacesltd.co.uk': 'contact@caringplacesltd.co.uk',
  'evccitysprint.co.uk': 'ksims@theelectricvan.co',
  'maxus-evc.co.uk': 'ksims@theelectricvan.co',
  'muskengineering.co.uk': 'ben@muskengineering.co.uk',
  'rmbgarage.co.uk': 'enquiries@rmbgarage.co.uk',
  'melanieparker.co.uk': 'hello@melanieparker.co.uk',
  'greenpathgardencare.co.uk': 'info@greenpathgardencare.co.uk',
  'primeprandmarketing.co.uk': 'harmony@primeprandmarketing.co.uk',
  'pslimited.uk': 'nicola@pslimited.uk.com',
  'swanwickkidsclub.co.uk': 'swanwickkidsclub@outlook.com',
  'woodlandwalkdaycare.co.uk': 'contact@woodlandwalkdaycare.co.uk',
  'wowstays.co.uk': 'paul@investedinproperty.co.uk',
  'ivyhouseresidentialhome.co.uk': 'julie@williscooper.com',
  'richfordvehiclesales.co.uk': 'phil@richfordmotors.com, csaunders@richfordmotors.com',
  'reynoldslogisticservices.com': 'darren@reynoldsls.co.uk',
};

// Microsoft Clarity project IDs, keyed by domain — provided by the owner
// (2 Jul 2026). These are public tracking identifiers (they appear in each
// site's page source), not secrets. The GA injector installs the Clarity
// tag wherever one is set. (Caring Places pending.)
export const CLARITY_PROJECTS = {
  'alphashunt.co.uk': 'xg3mss4msy',
  'caringplacesltd.co.uk': 'wc1ztw49v3',
  'ivyhouseresidentialhome.co.uk': 'xg3sbc4p1t',
  'rcmhomeimprovements.co.uk': 'xg3sombkfn',
  'maxus-evc.co.uk': 'xg3sy563qa',
  'richfordvehiclesales.co.uk': 'xg3t6nahb6',
  'evccitysprint.co.uk': 'xg3tgboqkv',
  'melanieparker.co.uk': 'xg3tpasvaj',
  'rmbgarage.co.uk': 'xg3twf08g5',
  'greenpathgardencare.co.uk': 'xg3u59bi4w',
  'muskengineering.co.uk': 'xg3udlsbmh',
  'swanwickkidsclub.co.uk': 'xg3utf6jha',
  'iwpg.co.uk': 'xg3v5sa9io',
  'northbearmedia.co.uk': 'wc20samifi',
  'woodlandwalkdaycare.co.uk': 'xg3vy1okig',
  'pslimited.uk': 'xg3w5kwwni',
  'primeprandmarketing.co.uk': 'xg3wcloljd',
  'wowstays.co.uk': 'xg3wjoxrm0',
  // New, small sites carry North Bear Media's own project (wc20samifi,
  // the one on northbearmedia.co.uk) and Pulse divides its figures up by
  // web address: see lib/clarity.js. Microsoft only lets a project be
  // made by hand in its console, so this is how a site gets Clarity
  // without anyone having to open it.
  'reynoldslogisticservices.com': 'wc20samifi',
  'arrasleacabins.com': 'wc20samifi',
};

// GA4 web measurement IDs, keyed by domain — read directly from NBM's own
// GA4 account (each property's web data stream). Like Clarity IDs these
// are PUBLIC (they appear in every page's source), not secrets. The
// in-app GA4 discovery was leaving these blank, which stalled the tag
// rollout ("waiting on a GA measurement ID"); loading them from this
// owner-confirmed map fills every blank deterministically. Manual edits
// in the app always win (only BLANK fields are filled).
export const GA_MEASUREMENT = {
  'williscooper.com': 'G-3P870GR1ZQ',
  'active-personnel.co.uk': 'G-27R2729ZBK',
  'iwpg.co.uk': 'G-QHLC82Q1KW',
  'northbearmedia.co.uk': 'G-9NX0CJ85CL',
  'caringplacesltd.co.uk': 'G-57BCDN5VTS',
  'primeprandmarketing.co.uk': 'G-ETTX5ZCWYW',
  'rcmhomeimprovements.co.uk': 'G-MGEREL8SFQ',
  'richfordvehiclesales.co.uk': 'G-Z5RX27WP2V',
  'maxus-evc.co.uk': 'G-T7CFY4BNKZ',
  'alphashunt.co.uk': 'G-3YKJX05JJ4',
  'ivyhouseresidentialhome.co.uk': 'G-JDE3V1EFV2',
  'pslimited.uk': 'G-PPYF902922',
  'rmbgarage.co.uk': 'G-5WT1S570JR',
  'wowstays.co.uk': 'G-B13EC6D2GG',
  'evccitysprint.co.uk': 'G-TEZ0FFLV2T',
  'greenpathgardencare.co.uk': 'G-NMSX1W8JPM',
  'swanwickkidsclub.co.uk': 'G-LWMK96TY1W',
  'muskengineering.co.uk': 'G-ZFNRCD6V17',
  'woodlandwalkdaycare.co.uk': 'G-29XJD64544',
  'melanieparker.co.uk': 'G-5VJGBD4YWR',
};

// GA4 PROPERTY IDs, keyed by domain — read from NBM's GA4 account (the
// numeric property behind each measurement ID). The report data fetch
// queries by property ID; sites loaded with only a measurement ID showed
// "analytics not connected" on their dashboards because this was blank.
export const GA_PROPERTY = {
  'williscooper.com': '544325864',
  'active-personnel.co.uk': '544332915',
  'iwpg.co.uk': '526989557',
  'northbearmedia.co.uk': '526994009',
  'caringplacesltd.co.uk': '533120439',
  'primeprandmarketing.co.uk': '541248640',
  'rcmhomeimprovements.co.uk': '541257675',
  'richfordvehiclesales.co.uk': '541271955',
  'maxus-evc.co.uk': '541282763',
  'alphashunt.co.uk': '541294057',
  'ivyhouseresidentialhome.co.uk': '541295397',
  'pslimited.uk': '541298626',
  'rmbgarage.co.uk': '541299194',
  'wowstays.co.uk': '541299533',
  'evccitysprint.co.uk': '541301551',
  'greenpathgardencare.co.uk': '541303151',
  'swanwickkidsclub.co.uk': '541307695',
  'muskengineering.co.uk': '541328965',
  'woodlandwalkdaycare.co.uk': '541334500',
  'melanieparker.co.uk': '541335650',
};

// Starter target keywords per site — the searches each business plausibly
// wants to win, grounded in their real Search Console queries + brand terms.
// Seeded ONCE into blank fields (flag below); the owner refines them in
// Edit site → Target keywords, and his edits/clears are never overwritten.
export const TARGET_KEYWORDS = {
  'northbearmedia.co.uk': 'brand photographer derbyshire, commercial videographer derby, content marketing agency derbyshire, north bear media',
  'caringplacesltd.co.uk': 'day services for adults with disabilities, supported living derbyshire, respite care derby, caring places',
  'iwpg.co.uk': 'industrial warehouse group, industrial units to let, warehouse space to rent, iwpg',
  'primeprandmarketing.co.uk': 'pr agency derby, marketing agency derbyshire, pr and marketing agency, prime pr',
  'rcmhomeimprovements.co.uk': 'home improvements derby, builder derby, rcm home improvements',
  'richfordvehiclesales.co.uk': 'used recovery truck for sale, recovery trucks for sale uk, richford vehicle sales',
  'maxus-evc.co.uk': 'maxus electric van dealer, electric commercial vehicles, electric van dealership uk',
  'alphashunt.co.uk': 'shunter vehicle hire, terminal tractor hire, alpha shunt',
  'ivyhouseresidentialhome.co.uk': 'care home mickleover, residential care home derby, ivy house care home',
  'pslimited.uk': 'personnel solutions, recruitment agency derby, ps limited',
  'rmbgarage.co.uk': 'garage ambergate, mot ambergate, mechanics near me, rmb garage',
  'wowstays.co.uk': 'wow stays, luxury holiday lets, self catering holiday accommodation',
  'evccitysprint.co.uk': 'electric van company, electric van leasing, evc city sprint',
  'greenpathgardencare.co.uk': 'gardener allestree, garden maintenance derby, greenpath garden care',
  'swanwickkidsclub.co.uk': 'holiday club swanwick, childcare swanwick, kids club derbyshire',
  'muskengineering.co.uk': 'process services peterborough, industrial pipework contractors, musk engineering',
  'woodlandwalkdaycare.co.uk': 'day nursery bottesford, childcare bottesford, woodland walk daycare',
  'melanieparker.co.uk': 'physiotherapy belper, home visit physio derbyshire, private physiotherapist derby',
  // Starter value only. The live list for this client is set deliberately
  // from their own ideal client profile, see STRATEGIC_KEYWORDS below.
  'williscooper.com': 'willis cooper',
  'active-personnel.co.uk': 'recruitment agency, active personnel',
  'ensohr.co.uk': 'enso hr, hr consultant',
  'cn-maintenance.com': 'cn maintenance, property maintenance',
  'reynoldslogisticservices.com': 'haulage nottingham, pallet distribution nottingham, warehousing nottingham, reynolds logistics',
  // Starter list drawn from the site's own homepage wording.
  'arrasleacabins.com': 'arraslea cabins, holiday cabins belper, cabins with hot tub peak district, hot tub cabins derbyshire, shepherds hut peak district',
};

// Sites the owner manages but whose DOMAINS he doesn't control (so no
// Hostinger DNS / no sc-domain). Rows are created here if missing; GA ids
// and contacts fill from the maps above; Search Console verifies via the
// GA tag (see verifyManagedSitesGsc) as a URL-prefix property.
export const MANAGED_SITES = [
  { name: 'Willis Cooper', domain: 'williscooper.com' },
  { name: 'Active Personnel', domain: 'active-personnel.co.uk' },
];

// New client sites to bring into the fleet: rows are created held
// (owner-only reports until reviewed), then onboardNewSites() wires up
// GA4 (find or CREATE the property), Search Console (DNS route when the
// domain is on our Hostinger, tag route otherwise) and the tag install —
// all hands-off. Add a name+domain here and the machinery does the rest.
export const NEW_SITES = [
  { name: 'Enso HR', domain: 'ensohr.co.uk' },
  { name: 'CN Maintenance', domain: 'cn-maintenance.com' },
  { name: 'Reynolds Logistics', domain: 'reynoldslogisticservices.com' },
  // Added before the new website exists: the domain is being moved over
  // from its old website builder and the site rebuilt. waitForTag keeps the
  // uptime monitor paused until OUR tracking code is seen on the live
  // homepage (see startMonitoringWhenLive), so the old site and the move
  // itself are never counted. "about" is the business in its own words,
  // from its current homepage, for the report writer.
  { name: 'Arraslea Cabins', domain: 'arrasleacabins.com', waitForTag: true,
    about: 'Four hand-crafted holiday cabins in Belper, on the edge of the Peak District, each private with its own hot tub: Rosewood, Bramble, Brock and the Shepherd\'s Cabin (The Hideaway). Guests check availability on Airbnb and can book direct.' },
];

// Keyword lists agreed with a client, rather than derived from their search
// data. deriveTargetKeywords() must never overwrite these, so each one is
// written straight onto the site and its entry removed from the auto
// register: a value matching neither the starter map nor an auto entry
// reads as owner authored, which is exactly what it is.
//
// Bump STRATEGIC_KEYWORDS_VERSION to roll out a revision. Raising the
// version re-applies every row, so edit a list and bump together.
export const STRATEGIC_KEYWORDS_VERSION = 1;

export const STRATEGIC_KEYWORDS = {
  // From Willis Cooper's ideal client profile, October 2026: a Xero and
  // Dext user who wants the full service and values advice. Price led
  // terms are left out on purpose, they attract the opposite client.
  'williscooper.com': 'chartered accountant belper, xero accountant derbyshire, cloud accounting belper, accountant for small business derbyshire, willis cooper',
};

// Proper business names, as each client writes it on their own website.
// Sites imported in bulk were named by machine from the domain
// ("Richfordvehiclesales"), and that name headed their reports and email
// subjects. Applied only while the stored name is still the machine-made
// one, so a name typed in the admin console is never overwritten.
export const CLIENT_NAMES = {
  'richfordvehiclesales.co.uk': 'Richford Motors Sales',
  'pslimited.uk': 'Personnel Solutions Ltd',
  'woodlandwalkdaycare.co.uk': 'Woodland Walk Day Care',
  'greenpathgardencare.co.uk': 'GreenPath Garden Care',
  'ivyhouseresidentialhome.co.uk': 'Ivy House Residential Home',
  'swanwickkidsclub.co.uk': 'Swanwick Kids Club',
  'muskengineering.co.uk': 'Musk Engineering',
  'maxus-evc.co.uk': 'Maxus EVC',
  'wowstays.co.uk': 'WOW Stays',
};
