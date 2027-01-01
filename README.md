# Scoresheet

Free chess game review for the chess.com account set in `js/config.js`. Every move gets a label and an explanation, and all games together show where to improve.

**Put it online**
1. Make a public GitHub repository called `chess-review` and push this folder to `main`.
2. Settings, Pages: set Source to "GitHub Actions".
3. Actions, "Review games and publish", Run workflow. The first run works through your history, newest 5 minute games first. After that it runs every night. Run it again if many games are left.

**Run it on a PC:** `python -m http.server 8080` in this folder, then open http://localhost:8080.

**How moves are judged.** Stockfish gives its three best moves for every position. The evaluation becomes points on chess.com's scale, and the label follows from the points a move gives away. The winning chances on screen use Lichess' curve.

| Label | Rule |
|---|---|
| Best | the engine's first choice |
| Excellent / Good / Inaccuracy / Mistake / Blunder | loses under 2.5 / 5.5 / 11 / 30 / more than 30 points |
| Mates | shortest mate is Best, up to twice as long Excellent, longer Good |
| Brilliant | gives up a piece that cannot be won straight back, it works, and the game was not won already |
| Great | the only move that keeps the result, and not an obvious one |
| Miss | does not punish the opponent's mistake, or misses a forced mate |
| Tricky | not the top choice, but only one hard to see reply holds |

The limits are fitted on games with known chess.com labels (`test/chesscom`).

Accuracy uses Lichess' published formula, so numbers differ a little from chess.com.

**Files:** `js/review.js` labels and explanations, `js/plan.js` the training plan, `js/insights.js` statistics, `cloud/analyze.mjs` nightly job, `data/` results. Tests: `npm test`.

Licence GPL-3.0. Uses Stockfish, chessground and the cburnett pieces (GPL), chess.js (BSD), the Lichess opening list (CC0) and Archivo (OFL).
