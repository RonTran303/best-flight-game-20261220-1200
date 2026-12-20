// MONSOON COURIER — content tables.
// Every number the HUD and title screen show is counted from these tables:
// 60 routes, 16 aircraft, 10 weathers, 4 times of day, 300 logbook stamps,
// 60 upgrades/contracts, 16 landing strips, 6 modes. Routes, stamps and
// contracts are assembled from named parts below so each entry has its own
// name, par time and difficulty instead of being a bare counter.

export const REGIONS = [
  { id: 'delta',    name: 'River Delta',    tint: '#3f9e57', water: '#1d7f8c', blurb: 'Braided rivers, rice mirrors, ferry crossings' },
  { id: 'harbour',  name: 'Harbour Coast',  tint: '#2e8f86', water: '#14607e', blurb: 'Quays, cranes, lighthouse, container stacks' },
  { id: 'islands',  name: 'Island Chain',   tint: '#57a86b', water: '#0f6f9e', blurb: 'Sand spits, reef shallows, fishing fleets' },
  { id: 'storm',    name: 'Storm Front',    tint: '#4a7a63', water: '#274b63', blurb: 'Gust walls, rain curtains, charged air' },
  { id: 'terraces', name: 'High Terraces',  tint: '#7aa24a', water: '#2b7f8f', blurb: 'Stepped paddies, ridge winds, cloud gaps' },
];

// 12 named legs per region = 60 routes. Each leg flies rings, lights
// beacons with stored charge, and ends in a graded landing before the tide.
const LEGS = {
  delta:    ['First Ferry', 'Nine Mouths', 'Reed Market', 'Buffalo Ford', 'Mirror Paddies', 'Old Canal Gate', 'Heron Bend', 'Salt Pan Run', 'Bamboo Raft Line', 'Lantern Village', 'Two Rivers Meet', 'Delta Crown'],
  harbour:  ['Crane Row', 'Lighthouse Turn', 'Container Maze', 'Ferry Wake', 'Breakwater Dash', 'Fish Market Bell', 'Dry Dock Loop', 'Harbour Mouth', 'Tugboat Slalom', 'Night Quay', 'Storm Surge Wall', 'Admiralty Reach'],
  islands:  ['First Sandspit', 'Reef Window', 'Turtle Cove', 'Palm Post Office', 'Lagoon Circuit', 'Shipwreck Marker', 'Pearl Diver Buoys', 'Volcano Shoulder', 'Atoll Post Run', 'Mangrove Maze', 'Sunken Bell', 'Last Island'],
  storm:    ['Gust Gate', 'Rain Curtain', 'Charge Harvest', 'Thunder Shelf', 'Crosswind Alley', 'Hail Pocket', 'Eye of the Squall', 'Lightning Ledger', 'Monsoon Wall', 'Downburst Dive', 'Tempest Post', 'Heart of the Front'],
  terraces: ['First Step', 'Cloud Stair', 'Ridge Runner', 'Waterfall Post', 'Tea Garden Turn', 'Stone Village', 'Eagle Thermal', 'Mist Terraces', 'Summit Mailbox', 'Gorge Crossing', 'High Paddy Mirror', 'Sky Terrace Crown'],
};

export const ROUTES = [];
REGIONS.forEach((region, r) => {
  LEGS[region.id].forEach((leg, i) => {
    const n = r * 12 + i;
    ROUTES.push({
      id: n,
      name: leg,
      region: region.id,
      regionName: region.name,
      rings: 6 + (i % 5) + r,                 // 6..14 rings
      beacons: 2 + ((i + r) % 4),             // 2..5 beacons to light
      par: 75 + i * 9 + r * 14,               // par time, seconds
      tide: 150 + i * 10 + r * 18,            // seconds before the tide closes the strip
      crosswind: Math.min(24, 2 + i + r * 3), // knots, worst on the storm front
      difficulty: 1 + Math.floor((i + r * 2) / 4), // 1..5
      seed: 1000 + n * 137,
    });
  });
});

// 16 kite-planes. speed / agility / charge / cargo are 1..10 hangar ratings.
export const AIRCRAFT = [
  { name: 'Paper Kite',      speed: 4, agility: 7, charge: 5, cargo: 3, hue: 8,   note: 'The guild trainer. Forgiving in a stall.' },
  { name: 'Delta Dart',      speed: 7, agility: 6, charge: 5, cargo: 4, hue: 150, note: 'Slim river runner with a bamboo spine.' },
  { name: 'Harbour Mule',    speed: 5, agility: 4, charge: 6, cargo: 9, hue: 32,  note: 'Hauls three mail sacks without complaint.' },
  { name: 'Reef Skimmer',    speed: 8, agility: 7, charge: 4, cargo: 3, hue: 190, note: 'Skims wave tops; hates a crosswind.' },
  { name: 'Monsoon Bat',     speed: 6, agility: 8, charge: 9, cargo: 4, hue: 265, note: 'Wide sail drinks charge from every gust.' },
  { name: 'Terrace Goat',    speed: 5, agility: 9, charge: 6, cargo: 5, hue: 95,  note: 'Climbs ridge thermals like a staircase.' },
  { name: 'Lantern Moth',    speed: 5, agility: 6, charge: 7, cargo: 6, hue: 45,  note: 'Night-post favourite, lamps all round.' },
  { name: 'Squall Hound',    speed: 9, agility: 6, charge: 6, cargo: 3, hue: 210, note: 'Built to chase the front, not flee it.' },
  { name: 'Paddy Heron',     speed: 6, agility: 7, charge: 6, cargo: 6, hue: 170, note: 'Long legs for flooded strips.' },
  { name: 'Copper Gull',     speed: 7, agility: 7, charge: 7, cargo: 5, hue: 22,  note: 'Copper sail rings faintly in charged air.' },
  { name: 'Typhoon Widow',   speed: 9, agility: 9, charge: 8, cargo: 2, hue: 330, note: 'Fast, twitchy, utterly unforgiving.' },
  { name: 'Ferry Queen',     speed: 6, agility: 5, charge: 8, cargo: 10, hue: 280, note: 'A flying ferry: passengers, parcels, piano.' },
  { name: 'Mist Walker',     speed: 6, agility: 8, charge: 8, cargo: 5, hue: 200, note: 'Fog lamps and a nose for beacons.' },
  { name: 'Ember Kestrel',   speed: 10, agility: 8, charge: 5, cargo: 2, hue: 0,   note: 'The time-trial dart. Hold on tight.' },
  { name: 'Old Admiral',     speed: 7, agility: 6, charge: 9, cargo: 8, hue: 230, note: 'Harbour flagship, brass and teak.' },
  { name: 'Storm Crown',     speed: 9, agility: 9, charge: 10, cargo: 6, hue: 48, note: 'Guildmaster\u2019s own. Earn it, then fly it.' },
];

// 10 weathers: wind knots, gust strength, rain, fog, charge rate from gusts.
export const WEATHERS = [
  { name: 'Calm Dawn Air',   wind: 2,  gust: 0.1, rain: 0,    fog: 0.05, chargeRate: 0.6 },
  { name: 'Trade Breeze',    wind: 8,  gust: 0.3, rain: 0,    fog: 0,    chargeRate: 1.0 },
  { name: 'River Mist',      wind: 3,  gust: 0.1, rain: 0,    fog: 0.55, chargeRate: 0.7 },
  { name: 'Passing Shower',  wind: 10, gust: 0.5, rain: 0.4,  fog: 0.15, chargeRate: 1.3 },
  { name: 'Monsoon Gusts',   wind: 16, gust: 0.9, rain: 0.6,  fog: 0.1,  chargeRate: 2.2 },
  { name: 'Crosswind Gale',  wind: 22, gust: 0.7, rain: 0.2,  fog: 0,    chargeRate: 1.8 },
  { name: 'Thunder Shelf',   wind: 18, gust: 1.0, rain: 0.8,  fog: 0.2,  chargeRate: 2.8 },
  { name: 'Hail Pocket',     wind: 14, gust: 0.8, rain: 1.0,  fog: 0.25, chargeRate: 2.0 },
  { name: 'Golden Calm',     wind: 4,  gust: 0.2, rain: 0,    fog: 0,    chargeRate: 0.8 },
  { name: 'Night Squall',    wind: 20, gust: 1.0, rain: 0.7,  fog: 0.3,  chargeRate: 2.5 },
];

export const TIMES = [
  { name: 'Dawn',  sky: ['#2b4a7a', '#e88a5a', '#ffd9a0'], sun: 0.18, amb: 0.75 },
  { name: 'Noon',  sky: ['#1d6fb8', '#5fb2e8', '#cfeef7'], sun: 0.75, amb: 1.0 },
  { name: 'Dusk',  sky: ['#33255e', '#c65a7a', '#ffb36b'], sun: 0.12, amb: 0.7 },
  { name: 'Night', sky: ['#060d24', '#12294d', '#1d3a5f'], sun: -0.2, amb: 0.45 },
];

// 16 landing strips for the Landing Challenge (and every route's finish).
export const STRIPS = [
  'Ferry Meadow', 'Harbour Roof', 'Sandspit Six', 'Terrace Shelf', 'Canal Bank',
  'Lighthouse Point', 'Paddy Dike', 'Container Top', 'Lagoon Raft', 'Ridge Saddle',
  'Village Green', 'Breakwater End', 'Mangrove Boardwalk', 'Summit Post', 'Atoll Causeway', 'Storm Refuge',
].map((name, i) => ({
  name,
  length: 260 + (i % 5) * 70,          // metres
  crosswind: (i * 3) % 23,             // knots
  slope: (i % 4) - 1,                  // -1..2 degrees
  tide: 90 + (i % 6) * 25,             // seconds before flooding
}));

// 60 upgrades & contracts: 30 hangar upgrades + 30 guild contracts.
const UPGRADE_PARTS = [
  ['Bamboo Spar', 'Sailcloth Weave', 'Copper Coil', 'Rain Gutter', 'Cargo Net', 'Storm Rudder',
   'Charge Capacitor', 'Beacon Lamp', 'Tide Gauge', 'Gust Vane', 'Feather Brake', 'Harbour Compass',
   'Reef Floats', 'Night Lanterns', 'Thermal Wing', 'Mail Saddle', 'Lightning Rod', 'Fog Horn',
   'Dive Fin', 'Parachute Parcel', 'Wind Ribbon', 'Ballast Tank', 'Signal Mirror', 'Ice Scraper',
   'Propeller Pitch', 'Kite Bridle', 'Anchor Hook', 'Chart Table', 'Soup Thermos', 'Guild Pennant'],
  ['Mk I', 'Mk II', 'Mk III'],
];
export const UPGRADES = UPGRADE_PARTS[0].map((base, i) => ({
  name: base + ' ' + UPGRADE_PARTS[1][i % 3],
  kind: 'upgrade',
  cost: 40 + i * 25,
  effect: ['+charge', '+agility', '+cargo', '+speed', '+hull'][i % 5],
}));
const CONTRACT_GIVERS = ['Ferry Guild', 'Harbour Office', 'Lighthouse Keeper', 'Tea Cooperative', 'Pearl Divers', 'Night Post'];
const CONTRACT_JOBS = ['urgent letters', 'medicine crate', 'wedding garlands', 'exam papers', 'fresh fish'];
export const CONTRACTS = [];
CONTRACT_GIVERS.forEach((giver, g) => {
  CONTRACT_JOBS.forEach((job, j) => {
    CONTRACTS.push({
      name: giver + ': ' + job,
      kind: 'contract',
      pay: 60 + g * 30 + j * 17,
      route: (g * 5 + j * 7) % 60,
    });
  });
});
export const UPGRADES_AND_CONTRACTS = [...UPGRADES, ...CONTRACTS]; // 60

// 300 logbook stamps: one per route for each of five feats.
export const STAMP_FEATS = ['First Delivery', 'All Rings', 'Beacons Lit', 'Gold Landing', 'Beat Par'];
export const STAMPS = [];
ROUTES.forEach((route) => {
  STAMP_FEATS.forEach((feat) => STAMPS.push({ route: route.name, feat, region: route.regionName }));
}); // 60 x 5 = 300

export const MODES = [
  { id: 'campaign', name: 'Campaign',          blurb: 'Fly the 60 guild routes in order, region by region.' },
  { id: 'trial',    name: 'Time Trial',        blurb: 'Rings against the clock. Par time earns the medal.' },
  { id: 'landing',  name: 'Landing Challenge', blurb: '16 strips, crosswinds, one graded touchdown each.' },
  { id: 'beacon',   name: 'Beacon Rush',       blurb: 'Light every harbour beacon before the tide turns.' },
  { id: 'free',     name: 'Free Flight',       blurb: 'No clock, no tide. Explore the delta at your pace.' },
  { id: 'daily',    name: 'Daily Route',       blurb: 'One seeded route a day, same for every courier.' },
];

export const RIVALS = [
  { name: 'Sable',  hue: 280, pace: 0.92 },
  { name: 'Pip',    hue: 120, pace: 0.85 },
  { name: 'Captain Rook', hue: 15, pace: 1.0 },
];

export const COUNTS = {
  routes: ROUTES.length,
  aircraft: AIRCRAFT.length,
  weathers: WEATHERS.length,
  times: TIMES.length,
  stamps: STAMPS.length,
  upgrades: UPGRADES_AND_CONTRACTS.length,
  strips: STRIPS.length,
  modes: MODES.length,
};
