// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2015 Shuang Chen (original min2phase, Java).
// JavaScript port, modified 2026-12-07: translated from Java to
// dependency-free Node 22 modules for this entry. See LICENSE and NOTICE.
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option)
// any later version.

// Shared constants and helpers for the min2phase port.
//
// This module is a hand-written JavaScript port of the corresponding parts of
// Chen Shuang's min2phase (GPL-3.0, https://github.com/cs0x7f/min2phase):
// Util.java (move/facelet numbering, permutation and combination coordinates,
// the move-merging Solution builder). The port is a translation, not a copy:
// control flow is restructured for JavaScript, 64-bit bit tricks are replaced
// with plain factorial-number-system loops, and Java's signed bytes become
// plain numbers (all values here are small and non-negative).

export const USE_TWIST_FLIP_PRUN = true;
export const USE_COMBP_PRUN = USE_TWIST_FLIP_PRUN;
export const MIN_P1LENGTH_PRE = 7;
export const MAX_DEPTH2 = 12;
export const MAX_PRE_MOVES = 20;

// Moves in "standard" numbering: face * 3 + power, faces U R F D L B,
// power 0 = clockwise quarter, 1 = half, 2 = counter-clockwise quarter.
export const MOVE_NAMES = [
  'U', 'U2', "U'", 'R', 'R2', "R'", 'F', 'F2', "F'",
  'D', 'D2', "D'", 'L', 'L2', "L'", 'B', 'B2', "B'",
];
// Phase-2 moves in "UD" numbering: U, U2, U', R2, F2, D, D2, D', L2, B2,
// R, R', F, F', L, L', B, B' (all 18 moves, UD order).
export const UD2STD = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16, 3, 5, 6, 8, 12, 14, 15, 17];
export const STD2UD = new Int8Array(18);
for (let i = 0; i < 18; i++) STD2UD[UD2STD[i]] = i;

// ckmv2bit[i]: bitmask of phase-2 moves disallowed after phase-2 move i
// (same face, or an opposite face in the wrong order).
export const CKMV2BIT = new Int32Array(11);
for (let i = 0; i < 10; i++) {
  const ix = UD2STD[i] / 3 | 0;
  let m = 0;
  for (let j = 0; j < 10; j++) {
    const jx = UD2STD[j] / 3 | 0;
    if (ix === jx || (ix % 3 === jx % 3 && ix >= jx)) m |= 1 << j;
  }
  CKMV2BIT[i] = m;
}

// Facelet positions, Kociemba order: U1..U9, R1..R9, F1..F9, D1..D9, L1..L9, B1..B9.
export const U = 0, R = 1, F = 2, D = 3, L = 4, B = 5;
export const CORNER_FACELET = [
  [8, 9, 20], [6, 18, 38], [0, 36, 47], [2, 45, 11],
  [29, 26, 15], [27, 44, 24], [33, 53, 42], [35, 17, 51],
];
export const EDGE_FACELET = [
  [5, 10], [7, 19], [3, 37], [1, 46], [32, 16], [28, 25],
  [30, 43], [34, 52], [23, 12], [21, 41], [50, 39], [48, 14],
];

const CNK = Array.from({ length: 13 }, () => new Int32Array(13));
for (let i = 0; i < 13; i++) {
  CNK[i][0] = CNK[i][i] = 1;
  for (let j = 1; j < i; j++) CNK[i][j] = CNK[i - 1][j - 1] + CNK[i - 1][j];
}
export const cnk = (n, k) => (k < 0 || k > n ? 0 : CNK[n][k]);

const FACT = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800, 39916800, 479001600];
export const factorial = (n) => FACT[n];

/** Parity of a permutation given by its Lehmer index. */
export function getNParity(idx, n) {
  let p = 0;
  for (let i = n - 2; i >= 0; i--) {
    p ^= idx % (n - i);
    idx = (idx / (n - i)) | 0;
  }
  return p & 1;
}

function setVal(arr, i, val, isEdge) {
  arr[i] = isEdge ? (val << 1) | (arr[i] & 1) : val | (arr[i] & ~7);
}
function getVal(arr, i, isEdge) {
  return isEdge ? arr[i] >> 1 : arr[i] & 7;
}

/** Lehmer index of the permutation in arr[0..n). */
export function getNPerm(arr, n, isEdge) {
  let idx = 0;
  const used = new Array(n).fill(false);
  for (let i = 0; i < n; i++) {
    const v = getVal(arr, i, isEdge);
    let rank = 0;
    for (let j = 0; j < v; j++) if (!used[j]) rank++;
    idx = idx * (n - i) + rank;
    used[v] = true;
  }
  return idx;
}

/** Set arr[0..n) to the permutation with Lehmer index idx. */
export function setNPerm(arr, idx, n, isEdge) {
  const pool = [];
  for (let i = 0; i < n; i++) pool.push(i);
  for (let i = 0; i < n; i++) {
    const f = FACT[n - 1 - i];
    const q = (idx / f) | 0;
    idx %= f;
    setVal(arr, i, pool.splice(q, 1)[0], isEdge);
  }
}

/**
 * Combination index: which 4 of the 12 (edges) or 8 (corners) positions hold
 * the cubies whose value has the `mask` bits (the UD-slice edges for mask 8,
 * the corners for mask 0). Mirrors Util.getComb.
 */
export function getComb(arr, mask, isEdge) {
  let idxC = 0;
  let r = 4;
  for (let i = arr.length - 1; i >= 0; i--) {
    if ((getVal(arr, i, isEdge) & 0xc) === mask) idxC += CNK[i][r--];
  }
  return idxC;
}

export function setComb(arr, idxC, mask, isEdge) {
  const end = arr.length - 1;
  let r = 4;
  let fill = end;
  for (let i = end; i >= 0; i--) {
    if (idxC >= CNK[i][r]) {
      idxC -= CNK[i][r--];
      setVal(arr, i, r | mask, isEdge);
    } else {
      if ((fill & 0xc) === mask) fill -= 4;
      setVal(arr, i, fill--, isEdge);
    }
  }
}

/** Facelet string (54 chars, U/R/F/D/L/B) -> cubie cube {ca, ea}. */
export function toCubieCube(f, cc) {
  for (let i = 0; i < 8; i++) cc.ca[i] = 0;
  for (let i = 0; i < 12; i++) cc.ea[i] = 0;
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    for (; ori < 3; ori++) if (f[CORNER_FACELET[i][ori]] === U || f[CORNER_FACELET[i][ori]] === D) break;
    const col1 = f[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = f[CORNER_FACELET[i][(ori + 2) % 3]];
    for (let j = 0; j < 8; j++) {
      if (col1 === (CORNER_FACELET[j][1] / 9 | 0) && col2 === (CORNER_FACELET[j][2] / 9 | 0)) {
        cc.ca[i] = (ori % 3) << 3 | j;
        break;
      }
    }
  }
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 12; j++) {
      if (f[EDGE_FACELET[i][0]] === (EDGE_FACELET[j][0] / 9 | 0) && f[EDGE_FACELET[i][1]] === (EDGE_FACELET[j][1] / 9 | 0)) {
        cc.ea[i] = j << 1;
        break;
      }
      if (f[EDGE_FACELET[i][0]] === (EDGE_FACELET[j][1] / 9 | 0) && f[EDGE_FACELET[i][1]] === (EDGE_FACELET[j][0] / 9 | 0)) {
        cc.ea[i] = (j << 1) | 1;
        break;
      }
    }
  }
}

/** Cubie cube -> facelet string (54 chars). */
export function toFaceCube(cc) {
  const ts = 'URFDLB';
  const f = new Array(54);
  for (let i = 0; i < 54; i++) f[i] = ts[i / 9 | 0];
  for (let c = 0; c < 8; c++) {
    const j = cc.ca[c] & 0x7;
    const ori = cc.ca[c] >> 3;
    for (let n = 0; n < 3; n++) f[CORNER_FACELET[c][(n + ori) % 3]] = ts[(CORNER_FACELET[j][n] / 9) | 0];
  }
  for (let e = 0; e < 12; e++) {
    const j = cc.ea[e] >> 1;
    const ori = cc.ea[e] & 1;
    for (let n = 0; n < 2; n++) f[EDGE_FACELET[e][(n + ori) % 2]] = ts[(EDGE_FACELET[j][n] / 9) | 0];
  }
  return f.join('');
}

/**
 * A solution move list that merges consecutive moves on the same axis
 * (U followed by U' cancels, U followed by U2 becomes U', ...), exactly as
 * min2phase's Util.Solution.appendSolMove does. Moves are standard 0..17.
 */
export class Solution {
  constructor() {
    this.length = 0;
    this.moves = new Int32Array(64);
    this.verbose = 0;
    this.urfIdx = 0;
    this.depth1 = 0;
  }
  setArgs(verbose, urfIdx, depth1) {
    this.verbose = verbose;
    this.urfIdx = urfIdx;
    this.depth1 = depth1;
  }
  append(curMove) {
    if (this.length === 0) {
      this.moves[this.length++] = curMove;
      return;
    }
    const axisCur = (curMove / 3) | 0;
    const axisLast = (this.moves[this.length - 1] / 3) | 0;
    if (axisCur === axisLast) {
      const pow = ((curMove % 3) + (this.moves[this.length - 1] % 3) + 1) % 4;
      if (pow === 3) this.length--;
      else this.moves[this.length - 1] = axisCur * 3 + pow;
      return;
    }
    if (this.length > 1 && axisCur % 3 === axisLast % 3 && axisCur === ((this.moves[this.length - 2] / 3) | 0)) {
      const pow = ((curMove % 3) + (this.moves[this.length - 2] % 3) + 1) % 4;
      if (pow === 3) {
        this.moves[this.length - 2] = this.moves[this.length - 1];
        this.length--;
      } else {
        this.moves[this.length - 2] = axisCur * 3 + pow;
      }
      return;
    }
    this.moves[this.length++] = curMove;
  }
  toArray() {
    return Array.from(this.moves.subarray(0, this.length));
  }
}
