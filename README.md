# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/linzc66/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/linzc66/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for make.fun's [Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) (`rubiks-cube-solver-01-run-20261206`): one program, `main.ts` (Node 22), answers 10 scrambled 3x3x3 cubes in a single run of at most 60 seconds, deterministically.

## Score

Practice set (the kit's, scored with the kit's own scorer): **787,974**, all 10 cubes answered (lengths 19, 16, 19, 16, 19, 15, 19, 18, 19, 16; mean 17.6). The house baseline (make.fun's two-phase 1.0.0, first solution of at most 22 moves) scores 585,405 on the same set, so this entry clears the bar a reward needs by about 200,000 points. Local run takes about 13 s for the 10 cubes.

## How it works

The engine is a JavaScript port of Chen Shuang's **min2phase** two-phase solver (`m2p-*.mjs`, GPL-3.0-or-later, see `NOTICE`): Herbert Kociemba's two-phase algorithm with 16-fold symmetry-reduced pruning tables (twist/flip/slice in phase 1; corner/edge/middle permutation with parity in phase 2), all tables built at runtime. The driver runs it in two passes and keeps the shortest solution that replays to a solved cube:

1. a guaranteed fallback: the kit engine's first solution of at most 22 moves (`twophase.mjs` + `cube.mjs`, MIT, see `NOTICE`);
2. min2phase with full pruning tables and a 10,000-probe budget;
3. for cubes still at 20 moves or longer, a second min2phase run with a 30,000-probe budget; the shorter verified solution wins.

Every candidate is replayed on the scrambled cube and kept only when the replay ends solved, so a wrong view can cost probes but never a wrong answer. All searches are cut off by fixed probe counts, never by the clock, so two runs write byte-identical answers.

## Layout

- `main.ts` — the driver (this entry's own code)
- `m2p-util.mjs`, `m2p-cubie.mjs`, `m2p-coord.mjs`, `m2p-coordconst.mjs`, `m2p-search.mjs` — the min2phase port (GPL-3.0-or-later, see `NOTICE`)
- `cube.mjs`, `twophase.mjs`, `NOTICE` — the kit's two-phase engine (MIT, derived from cubejs 1.3.2), used only for the fallback
- `.makefun/owner.json` — the entrant's wallet
- `LICENSE` — GPL-3.0-or-later

## Run it locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`out/<id>/solution.txt` holds one move string per cube (half-turn metric: `U`, `U2`, `U'` each count one move).
