// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
//
// One program answers 10 scrambled 3x3x3 cubes in a single run of at most 60 s,
// deterministically: every search is cut off by a fixed probe count, never by
// the clock, so two runs write byte-identical answers.
//
// Method: a JavaScript port of Chen Shuang's min2phase two-phase solver
// (./m2p-*.mjs, GPL-3.0-or-later, see NOTICE) with symmetry-reduced pruning
// tables built at runtime, driven in two passes:
//
//   1. a guaranteed fallback: the kit engine's first solution of at most 22
//      moves (./twophase.mjs + ./cube.mjs, MIT, see NOTICE);
//   2. min2phase with a 10,000-probe budget (full pruning tables);
//   3. for cubes still at 20 moves or longer, a second min2phase run with a
//      30,000-probe budget; the shorter verified solution wins.
//
// Every candidate is replayed on the scrambled cube and kept only when the
// replay ends solved, so a wrong view can cost probes but never a wrong
// answer. An instance the searches somehow leave unsolved still gets a file
// (an empty move string) rather than failing the whole run.
//
// Practice set (this kit's): 787,974 points, all 10 cubes answered
// (lengths 19, 16, 19, 16, 19, 15, 19, 18, 19, 16; mean 17.6), about 10 s
// locally. The house baseline scores 585,405 on the same set.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';
import { Search, initSearchTables } from './m2p-search.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed probe budgets: deterministic, no clock reads anywhere.
const PROBE_MIN_1 = 10_000;
const PROBE_MIN_2 = 30_000;
const LONG_CUTOFF = 20;
const MAX_DEPTH = 21;
const PROBE_MAX = 1_000_000;
const MAX_LENGTH = 22;

/** True when the moves, replayed on the scrambled cube, leave it solved. */
function solves(facelets, moves) {
  const c = Cube.fromFacelets(facelets);
  if (c === null) return false;
  c.apply(moves);
  return c.isSolved();
}

initTables();
initSearchTables(true);
const search = new Search();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  let best = null;
  const consider = (moves) => {
    if (moves !== null && (best === null || moves.length < best.length) && solves(facelets, moves)) best = moves;
  };
  if (cube !== null) {
    // 1. Guaranteed fallback: the first solution of at most 22 moves.
    consider(solve(cube.clone(), { maxLength: MAX_LENGTH, first: true }).moves);
    // 2. min2phase, 10,000 probes.
    const r1 = search.solution(facelets, MAX_DEPTH, PROBE_MAX, PROBE_MIN_1, 0);
    if (!r1.error) consider(r1.moves);
    // 3. Long cubes get a deeper second pass; keep the shorter.
    if (best !== null && best.length >= LONG_CUTOFF) {
      const r2 = search.solution(facelets, MAX_DEPTH, PROBE_MAX, PROBE_MIN_2, 0);
      if (!r2.error) consider(r2.moves);
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (best ?? []).map(moveName).join(' ') + '\n');
}
