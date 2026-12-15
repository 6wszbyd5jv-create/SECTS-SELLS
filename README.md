# 'Sects Sells

A browser game about breeding bugs and betting on them. Breed bugs with their own body plans, legs and weapons, then fight, sumo and race them. Bet on pro bugs, buy winners, or enter your own.

Everything is drawn and made in code. There are no image or sound files.

## Run it

The game loads its data files with `fetch`, so open it through a local server, not by double-clicking `index.html`.

On Windows, from this folder:

    powershell -ExecutionPolicy Bypass -File tools/serve.ps1

Then open http://127.0.0.1:8765/

## Folders

- `src/` the game code, one file per part. Each file starts with a one-line note on what it is. The main ones:
  - `main.js` starts the game (frame loop, boot). `core.js` holds the shared state and UI helpers.
  - Screens: `tank.js`, `shop.js`, `arena.js`, `seasons.js`, `sumo.js`, `races.js`, `stomp.js`, `fightui.js`, `sandbox.js`.
  - Fights: `fight.js` (the fight itself), `brain.js` (what bugs decide), `fightdraw.js`, `arenamap.js`.
  - Bugs: `bug.js` (genes and breeding), `creature.js` (the physics body), `morph.js`, `parts.js`, `drawbug.js`.
  - `save.js` saves in the browser; `migrate.js` updates old saves; `devtools.js` holds the test tools.
- Fights are replayable: each fight uses its own seeded random numbers and clock, so the same map, bugs and seed
  give the same fight.
- `data/` species, traits, parts and settings as JSON.
- `tools/` helper scripts: `serve.ps1` (local server), `shot.ps1` (headless screenshot and console log), `drive.ps1` (drive the page and take screenshots).
- `DESIGN.md` the design plan and notes.

## Tests

Needs Chrome or Edge. Runs the game headless, plays it, and fails on any page error:

    powershell -ExecutionPolicy Bypass -File tools/test-all.ps1

## Test tools

Add these to the address:

- `?replaytest=N` checks that N fights replay exactly from the same seed.
- `?traitsim=N` and `?stompsim=N` run trait and stomp checks.

- `?roster` shows all species.
- `?speciessim=N` runs N brawls of purebred bugs and prints win rates. Add `&sumo` or `&race=lanes` / `&race=open` for those events.
- `?auto` plays by itself (used for smoke tests).

## Name

Earlier names were Brood Brawl and Big Bet Bugs. The name is 'Sects Sells.
