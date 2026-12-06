// Rubik's Cube solver for make.fun's rubiks-cube-solver-01-run-20261206.
//
// One program answers 10 scrambled 3x3x3 cubes in a single run of at most 60 s,
// deterministically: every search is cut off by a fixed NODE count, never by the
// clock, so two runs write byte-identical answers.
//
// Method: Herbert Kociemba's two-phase algorithm as the kit's engine implements
// it (./twophase.mjs + ./cube.mjs, MIT, see NOTICE). The engine on its own,
// first solution of at most 22 moves, is the house baseline (practice score
// about 565,000). This driver beats it by searching longer and from more angles,
// and keeps the shortest solution that replays to a solved cube:
//
//   1. a guaranteed fallback: the first solution of at most 22 moves;
//   2. a longer search of the cube itself (3M nodes);
//   3. a longer search of the INVERSE cube: a solution of the inverse, run
//      backwards with every move inverted, solves the cube;
//   4-5. longer searches of the cube seen after two whole-cube rotations
//      (RX, RZ below), which give the two-phase search a different U/D axis;
//   6-7. longer searches of the inverse of each rotated cube;
//   8. one-move PREFIX views: for each of the 18 moves P, solve P o C (the cube
//      with P applied on the left); if S solves it, S followed by P solves C,
//      one move longer. A lucky short S can still win a move overall.
//
// Every candidate is replayed on the scrambled cube and kept only when the
// replay ends solved, so a wrong view can cost nodes but never a wrong answer.
// An instance the searches somehow leave unsolved still gets a file (an empty
// move string) rather than failing the whole run.
//
// Practice set (this kit's): 705,768 points, all 10 cubes answered
// (lengths 19, 20, 19, 19, 19, 19, 20, 19, 20, 16; mean 19.0), about 13 s
// locally. The house baseline scores about 565,000 on the same set.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Cube, moveName } from './cube.mjs';
import { initTables, solve } from './twophase.mjs';

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// Fixed node budgets: deterministic, no clock reads anywhere.
const NODES = 3_000_000;
const PREFIX_NODES = 500_000;
const MAX_LENGTH = 22;
const FACES = 'URFDLB';

// Whole-cube rotations, worked out from the 3D coordinates of the 54 facelets
// (a facelet is (face, row, col); the normal coordinate is +/-3 so no two
// facelets share a position). RX turns +90 about the R axis, RZ +90 about F:
//   RX: U -> F, F -> D, D -> B, B -> U, R -> R, L -> L
//   RZ: R -> U, U -> L, L -> D, D -> R, F -> F, B -> B
// PERM[i] is the source facelet whose sticker lands at new position i; PHI[f]
// is the new face of old face f. Positions alone would leave the centres
// permuted (not a valid Kociemba string), so the colour letters are renamed by
// PHI as well: the result is the conjugate cube, a genuine cube state, and a
// solution of it maps back through PHI^-1 (same move order, face relabelled,
// power unchanged: a rotation keeps clockwise clockwise).
const RX_PERM = [53, 52, 51, 50, 49, 48, 47, 46, 45, 11, 14, 17, 10, 13, 16, 9, 12, 15, 0, 1, 2, 3, 4, 5, 6, 7, 8, 18, 19, 20, 21, 22, 23, 24, 25, 26, 42, 39, 36, 43, 40, 37, 44, 41, 38, 35, 34, 33, 32, 31, 30, 29, 28, 27];
const RX_PHI = [2, 1, 3, 5, 4, 0];
const RZ_PERM = [11, 14, 17, 10, 13, 16, 9, 12, 15, 29, 32, 35, 28, 31, 34, 27, 30, 33, 20, 23, 26, 19, 22, 25, 18, 21, 24, 38, 41, 44, 37, 40, 43, 36, 39, 42, 2, 5, 8, 1, 4, 7, 0, 3, 6, 51, 48, 45, 52, 49, 46, 53, 50, 47];
const RZ_PHI = [4, 0, 2, 1, 3, 5];
const ROTATIONS = [[RX_PERM, RX_PHI], [RZ_PERM, RZ_PHI]];

/** The cube string after a whole-cube rotation (positions + colour rename). */
function rotateCubeString(s, perm, phi) {
  let out = '';
  for (let i = 0; i < 54; i++) out += FACES[phi[FACES.indexOf(s[perm[i]])]];
  return out;
}

/** A move list from a rotated frame back to the cube's own frame. */
function mapMovesBack(moves, phi) {
  const inv = new Array(6);
  for (let f = 0; f < 6; f++) inv[phi[f]] = f;
  return moves.map((m) => inv[(m / 3) | 0] * 3 + (m % 3));
}

/** The inverse cube: C' with C * C' = the solved cube, in the engine's
 * multiply convention (cube.cornerMultiply/edgeMultiply). */
function inverseCube(c) {
  const out = new Cube();
  for (let i = 0; i < 8; i++) out.cp[c.cp[i]] = i;
  for (let to = 0; to < 8; to++) out.co[to] = (3 - c.co[out.cp[to]]) % 3;
  for (let i = 0; i < 12; i++) out.ep[c.ep[i]] = i;
  for (let to = 0; to < 12; to++) out.eo[to] = (2 - c.eo[out.ep[to]]) % 2;
  return out;
}

/** The inverse of a move list: reversed order, each move inverted
 * (quarter <-> counter-quarter, half stays a half). */
function invertMoves(moves) {
  return moves.slice().reverse().map((m) => ((m / 3) | 0) * 3 + (m % 3 === 0 ? 2 : m % 3 === 2 ? 0 : 1));
}

/** The cube P o C: the move P applied on the left of C. */
function prefixCube(cube, p) {
  const pc = new Cube().apply([p]);
  pc.cornerMultiply(cube).edgeMultiply(cube);
  return pc;
}

/** True when the moves, replayed on the scrambled cube, leave it solved. */
function solves(facelets, moves) {
  const c = Cube.fromFacelets(facelets);
  if (c === null) return false;
  c.apply(moves);
  return c.isSolved();
}

initTables();
for (const id of readdirSync(I).sort()) {
  const facelets = readFileSync(join(I, id, 'cube.txt'), 'utf8').trim();
  const cube = Cube.fromFacelets(facelets);
  let best = null;
  const consider = (moves) => {
    if (moves !== null && (best === null || moves.length < best.length) && solves(facelets, moves)) best = moves;
  };
  if (cube !== null) {
    // 1. Guaranteed fallback: the first solution of at most 22 moves.
    consider(solve(cube, { maxLength: MAX_LENGTH, first: true }).moves);
    // 2. Longer search of the cube itself.
    consider(solve(cube.clone(), { maxLength: MAX_LENGTH, nodes: NODES, first: false }).moves);
    // 3. Longer search of the inverse cube.
    const inv = solve(inverseCube(cube), { maxLength: MAX_LENGTH, nodes: NODES, first: false });
    if (inv.moves !== null) consider(invertMoves(inv.moves));
    // 4-7. Each rotation, and the inverse of each rotation.
    for (const [perm, phi] of ROTATIONS) {
      const rot = Cube.fromFacelets(rotateCubeString(facelets, perm, phi));
      if (rot === null) continue;
      const r = solve(rot, { maxLength: MAX_LENGTH, nodes: NODES, first: false });
      if (r.moves !== null) consider(mapMovesBack(r.moves, phi));
      const ri = solve(inverseCube(rot), { maxLength: MAX_LENGTH, nodes: NODES, first: false });
      if (ri.moves !== null) consider(mapMovesBack(invertMoves(ri.moves), phi));
    }
    // 8. One-move prefixes: solve P o C, then append P.
    for (let p = 0; p < 18; p++) {
      const r = solve(prefixCube(cube, p), { maxLength: MAX_LENGTH - 1, nodes: PREFIX_NODES, first: false });
      if (r.moves !== null) consider(r.moves.concat([p]));
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), (best ?? []).map(moveName).join(' ') + '\n');
}
