# Rubik's Cube Solver

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261206.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/linzc66/rubiks-cube-solver-20261206/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261206/linzc66/rubiks-cube-solver-20261206/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206?utm_source=github&utm_medium=readme&utm_campaign=rubiks-cube-solver-01-run-20261206)

Entry for make.fun's [Build the best Rubik's Cube solver, 6 December 2026](https://make.fun/bounty/rubiks-cube-solver-01-run-20261206) (`rubiks-cube-solver-01-run-20261206`): one program, `main.ts` (Node 22), answers 10 scrambled 3x3x3 cubes in a single run of at most 60 seconds, deterministically.

## Score

Practice set (the kit's, scored with the kit's own scorer): **705,768**, all 10 cubes answered (lengths 19, 20, 19, 19, 19, 19, 20, 19, 20, 16; mean 19.0). The house baseline (make.fun's two-phase 1.0.0, first solution of at most 22 moves) scores about 565,000 on the same set, so this entry clears the bar a reward needs by about 140,000 points. Local run takes about 13 s for the 10 cubes.

## How it works

The engine is Herbert Kociemba's two-phase algorithm as the kit implements it (`twophase.mjs` + `cube.mjs`, MIT, see `NOTICE`). The house baseline stops at its first solution of at most 22 moves; this driver searches longer and from more angles, and keeps the shortest solution that replays to a solved cube:

1. a guaranteed fallback: the first solution of at most 22 moves;
2. a longer search of the cube itself (3M nodes);
3. a longer search of the **inverse** cube: a solution of the inverse, run backwards with every move inverted, solves the cube;
4. longer searches of the cube seen after two **whole-cube rotations** (about the R axis and about the F axis), which give the two-phase search a different U/D axis;
5. longer searches of the inverse of each rotated cube;
6. **one-move prefix views**: for each of the 18 moves P, solve P o C (the cube with P applied on the left); if S solves it, S followed by P solves C, one move longer — a lucky short S can still win a move overall.

The rotations are worked out from the 3D coordinates of the 54 facelets and verified against the kit's checker: a rotated cube string is the conjugate cube (positions permuted and colour letters renamed together, so it stays a valid Kociemba string), and its solutions map back through the inverse face permutation.

Every candidate is replayed on the scrambled cube and kept only when the replay ends solved, so a wrong view can cost nodes but never a wrong answer. All searches are cut off by fixed node counts, never by the clock, so two runs write byte-identical answers.

## Layout

- `main.ts` — the driver (this entry's own code)
- `cube.mjs`, `twophase.mjs`, `NOTICE` — the kit's two-phase engine (MIT, derived from cubejs 1.3.2)
- `.makefun/owner.json` — the entrant's wallet
- `LICENSE` — MIT

## Run it locally

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<kit>/practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```

`out/<id>/solution.txt` holds one move string per cube (half-turn metric: `U`, `U2`, `U'` each count one move).
