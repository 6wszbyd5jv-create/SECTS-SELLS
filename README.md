# 'Sects Sells

A browser game about breeding bugs and betting on them. Breed bugs with their own body plans, legs and weapons, then fight, sumo and race them. Bet on pro bugs, buy winners, or enter your own.

Everything is drawn and made in code. There are no image or sound files.

## Run it

The game loads its data files with `fetch`, so open it through a local server, not by double-clicking `index.html`.

On Windows, from this folder:

    powershell -ExecutionPolicy Bypass -File tools/serve.ps1

Then open http://127.0.0.1:8765/

## Folders

- `src/` the game code. `main.js` is the screens, `fight.js` the fights, `creature.js` the bug bodies.
- `data/` species, traits, parts and settings as JSON.
- `tools/` helper scripts: `serve.ps1` (local server), `shot.ps1` (headless screenshot and console log), `drive.ps1` (drive the page and take screenshots).
- `DESIGN.md` the design plan and notes.

## Test tools

Add these to the address:

- `?roster` shows all species.
- `?speciessim=N` runs N brawls of purebred bugs and prints win rates. Add `&sumo` or `&race=lanes` / `&race=open` for those events.
- `?auto` plays by itself (used for smoke tests).

## Name

Earlier names were Brood Brawl and Big Bet Bugs. The name is 'Sects Sells.
