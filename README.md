# Monsoon Courier

[![make.fun](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/c/best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/RonTran303/best-flight-game-20261220-1200/rank.svg)](https://make.fun/c/best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/RonTran303/best-flight-game-20261220-1200/reward.svg)](https://make.fun/c/best-flight-game-20261220-1200)

**Dive through monsoon gusts to charge your kite-plane, then spend that
charge lighting harbour beacons before the tide closes the runway.**

You are a courier of the Guild of Storm-Wind Couriers, flying a sail-winged
kite-plane over a river delta of braided channels, rice mirrors, harbour
cranes, island chains, a living storm front and stepped high terraces.
Charge is your fuel: diving and riding gusts fill the coils, throttle and
beacon-lighting drain them. Thread the gold rings, light every beacon,
race three rival couriers, and put the plane down on a graded strip —
glide-path lights, crosswind and all — before the tide floods it.

## Content

- **60 routes** across 5 regions (River Delta, Harbour Coast, Island
  Chain, Storm Front, High Terraces), each with rings, beacons, a par
  time, a tide deadline and a crosswind rating
- **16 aircraft** with speed / agility / charge / cargo ratings
- **10 weathers** (calm dawn air to night squall) and **4 times of day**
- **300 logbook stamps** (5 feats × 60 routes), medals against par
- **60 upgrades & guild contracts** at the hangar desk
- **16 landing strips** for the Landing Challenge
- **6 modes**: Campaign, Time Trial, Landing Challenge, Beacon Rush,
  Free Flight, Daily Route
- Stall, crosswind drift, charge-as-fuel, hull damage, rival couriers,
  minimap, compass tape, attitude ball, tide timer, graded landings

## Controls

- Arrow keys / WASD — bank, turn, climb, dive (diving charges the coils)
- Q / E — throttle down / up
- SPACE — light a beacon when close (costs 18 charge)
- Mouse drag — steer; click buttons and lists; double-click lights a beacon
- H — hangar & route map · ESC — pause · M — mute · 1–6 — jump into a mode

## Run it

Static files, no build step, no network: serve `game/` with any static
server (`node serve.ts`, then open http://localhost:8080) or open
`game/index.html` in desktop Chrome.

`main.ts` (Node 22, standard library only) hands the entry in: it copies
`game/` and `screenshots/` to `/output` (or `MAKEFUN_OUTPUT_DIR`) and
writes `dossier.json` with `buildDossier` from the vendored
`vendor/makefun-game.ts`.

## License

MIT — see [LICENSE](LICENSE).
