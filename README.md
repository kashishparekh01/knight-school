# Knight School — Chess Studio

A personal chess trainer that runs entirely in the browser. It can be installed on a phone or computer and works offline. GitHub sync is optional.

**Play:** https://kashishparekh01.github.io/knight-school/

The published repository holds only the contents of `app/`, at its root. The `app/`, `tools/`, `tests/` and `dist/` paths below refer to the full source folder.

## Run it
Browsers will not load the app by double-clicking `app/index.html`; serve it instead:

    py -m http.server 8765 --bind 127.0.0.1 --directory app

Then open http://localhost:8765. (On macOS or Linux use `python3`.)

In a copy of the published repository, use `--directory .` instead.

## Install and play offline
On Android, open the site in Chrome and choose ⋮ > Add to Home screen > Install. The first visit saves the whole app on the device, including Stockfish. Updates download in the background and take effect after you close every open copy and open it again.

Imported packs and progress are stored in the browser. Uninstalling the app or clearing site data can erase them, so export a backup now and then.

## Features
- **Train:** click, drag or touch; hints, solutions, promotion choice, move history and generated explanations. A move that differs from the stored solution is checked by Stockfish and accepted if it is just as strong.
- **Evaluation bar:** follows every move live on the training and analysis boards. It fills completely for a forced mate (`M2`) or a finished game (`1-0`). ± Eval hides it if you do not want the clue.
- **Missing piece:** place a piece so that it gives checkmate.
- **Openings:** explore or drill 13 openings, and add your own repertoire lines.
- **Review and progress:** spaced repetition, accuracy, backup and restore.
- **Library:** keep several puzzle packs, stored in this browser only.
- **Analysis:** variation tree, FEN and PGN with variations, engine analysis, and play at four strengths.

## Sync across devices
Create a separate private GitHub repository initialized with a README. Under Progress > Connect GitHub, enter its owner/name and a fine-grained token with Contents read and write access only for that repository. Repeat on each device. Give the token an expiry date. Remember token stores it unencrypted in that browser, so choose it only on your own devices. Otherwise reconnect after reopening the app.

The browser saves changes locally and sends them when connected. Results, review schedules, opening practice and repertoire lines are stored in knight-school-progress.json in the private repository. GitHub retains the file history. Reset progress affects every synced device. Private packs must be imported separately on each device. To bring over existing progress, export a backup from the old browser and restore it on the new site.

The game checks for updates when opened, when you return to the tab, and every minute while open. Use Sync now to check immediately.

## Puzzle pack format
```json
{"title":"My pack","puzzles":[
 {"id":"1","chapter":"Mate in one","fen":"6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1","line":["e1e8"],"mate":1},
 {"id":"2","type":"placement","chapter":"Missing piece","fen":"7k/8/5K2/8/8/8/8/8 b - - 0 1","place":"wq"}
]}
```
- `line` holds coordinate moves (promotion: `a7a8n`), alternating solver and reply. Every line is replayed on import; invalid or duplicate exercises are skipped and counted.
- `mate` is the number of moves; the line must then end in checkmate.
- `accepted` lists other correct first moves. `page` and `confidence` are shown if present.
- `task` replaces the default heading "Find the tactical move", for example "Find the drawing move".
- `quality: "suspect"` hides an exercise until "Include flagged" is ticked.
- For `placement`, the side to move is the one being mated and `place` is the missing piece. Mating squares are computed; add `"goal":"win","solution":["e6"]` when the piece wins without giving mate.

## Build and test
    py tools/build.py                       # writes dist/
    node tests/core.test.mjs                # logic
    node tests/sync.test.mjs                # sync
    node tests/browser.test.mjs <path to playwright/index.mjs> http://127.0.0.1:8765/   # Microsoft Edge, or set KS_BROWSER=/path/to/any/chromium/browser

The build updates the file list and version in `app/sw.js`, then writes `dist/knight-school-publishable.zip`. Always build before publishing: installed copies only update when that version changes. If there are any `private-*.json` packs next to this file (`*.original.json` is ignored) it also writes them all into the standalone `dist/knight-school-private.html`, and it stops if any private position has reached a publishable file.

## Publishing
Upload only the contents of `app/`, and serve `.wasm` as `application/wasm`. Never upload the private packs or the private HTML: they contain positions taken from books. Stockfish is GPLv3, so keep the notices and provide its corresponding source as the licence requires.

## Third-party components
- chess.js 1.4.0, BSD 2-Clause: https://github.com/jhlywa/chess.js
- Stockfish.js 19.0.2, GPLv3: https://github.com/nmrugg/stockfish.js (engine: https://github.com/official-stockfish/Stockfish)
