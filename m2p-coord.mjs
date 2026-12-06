// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2015 Shuang Chen (original min2phase, Java).
// JavaScript port, modified 2026-12-07: translated from Java to
// dependency-free Node 22 modules for this entry. See LICENSE and NOTICE.
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option)
// any later version.

// CoordCube: the phase-1 / phase-2 coordinate representation and the
// pruning tables, built at runtime.
//
// Hand-written JavaScript port of Chen Shuang's min2phase (GPL-3.0,
// https://github.com/cs0x7f/min2phase), CoordCube.java. Pruning tables are
// int[] arrays holding 8 nibbles each; setPruning XORs (the tables are
// filled with 0x11111111 and nibble values are the true depths, see
// initRawSymPrun). Phase 1: (twist, flip, slice) with 16-fold symmetry.
// Phase 2: (CPerm, EPerm, MPerm, CCombP) with slice parity.

import {
  CubieCube, FlipR2S, FlipS2R, FlipS2RF, SymStateFlip, SymStateTwist,
  SymStatePerm, TwistS2R, EPermS2R, Perm2CombP, PermInvEdgeSym, MPermInv,
  CubeSym, moveCube, SymMove, SymMult, SymMultInv, Sym8Move, SymMoveUD,
  CornMult, EdgeMult, CornConjugate, EdgeConjugate,
  initFlipSym2Raw, initTwistSym2Raw, initPermSym2Raw,
} from './m2p-cubie.mjs';
import {
  N_COMB, N_FLIP, N_FLIP_SYM, N_MPERM, N_MOVES, N_MOVES2, N_PERM, N_PERM_SYM,
  N_SLICE, N_TWIST, N_TWIST_SYM, P2_PARITY_MOVE,
} from './m2p-coordconst.mjs';
import { SYM_E2C_MAGIC } from './m2p-cubie.mjs';
import { UD2STD, USE_COMBP_PRUN } from './m2p-util.mjs';

// Phase 1 move tables.
export const UDSliceMove = Array.from({ length: N_SLICE }, () => new Int16Array(N_MOVES));
export const TwistMove = Array.from({ length: N_TWIST_SYM }, () => new Int16Array(N_MOVES));
export const FlipMove = Array.from({ length: N_FLIP_SYM }, () => new Int16Array(N_MOVES));
export const UDSliceConj = Array.from({ length: N_SLICE }, () => new Int16Array(8));

// Phase 2 move tables.
export const CPermMove = Array.from({ length: N_PERM_SYM }, () => new Uint16Array(N_MOVES2));
export const EPermMove = Array.from({ length: N_PERM_SYM }, () => new Uint16Array(N_MOVES2));
export const MPermMove = Array.from({ length: N_MPERM }, () => new Int8Array(N_MOVES2));
export const MPermConj = Array.from({ length: N_MPERM }, () => new Int8Array(16));
export const CCombPMove = Array.from({ length: N_COMB }, () => new Int16Array(N_MOVES2));
export const CCombPConj = Array.from({ length: N_COMB }, () => new Int16Array(16));

// Pruning tables (int[]: 8 nibbles per int, XOR updates).
export const UDSliceTwistPrun = new Int32Array((N_SLICE * N_TWIST_SYM / 8 | 0) + 1);
export const UDSliceFlipPrun = new Int32Array((N_SLICE * N_FLIP_SYM / 8 | 0) + 1);
export const TwistFlipPrun = new Int32Array((N_FLIP * N_TWIST_SYM / 8 | 0) + 1);
export const MCPermPrun = new Int32Array((N_MPERM * N_PERM_SYM / 8 | 0) + 1);
export const EPermCCombPPrun = new Int32Array((N_COMB * N_PERM_SYM / 8 | 0) + 1);

export function getPruning(table, index) {
  return (table[index >> 3] >> (index << 2)) & 0xf;
}
export function setPruning(table, index, value) {
  table[index >> 3] ^= value << (index << 2);
}

function hasZero(val) {
  return (((val - 0x11111111) & ~val & 0x88888888) !== 0);
}

function initUDSliceMoveConj() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_SLICE; i++) {
    c.setUDSlice(i);
    for (let j = 0; j < N_MOVES; j += 3) {
      EdgeMult(c, moveCube[j], d);
      UDSliceMove[i][j] = d.getUDSlice();
    }
    for (let j = 0; j < 16; j += 2) {
      EdgeConjugate(c, SymMultInv[0][j], d);
      UDSliceConj[i][j >> 1] = d.getUDSlice();
    }
  }
  for (let i = 0; i < N_SLICE; i++) {
    for (let j = 0; j < N_MOVES; j += 3) {
      let udslice = UDSliceMove[i][j];
      for (let k = 1; k < 3; k++) {
        udslice = UDSliceMove[udslice][j];
        UDSliceMove[i][j + k] = udslice;
      }
    }
  }
}

function initFlipMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_FLIP_SYM; i++) {
    c.setFlip(FlipS2R[i]);
    for (let j = 0; j < N_MOVES; j++) {
      EdgeMult(c, moveCube[j], d);
      FlipMove[i][j] = d.getFlipSym();
    }
  }
}

function initTwistMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_TWIST_SYM; i++) {
    c.setTwist(TwistS2R[i]);
    for (let j = 0; j < N_MOVES; j++) {
      CornMult(c, moveCube[j], d);
      TwistMove[i][j] = d.getTwistSym();
    }
  }
}

function initCPermMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_PERM_SYM; i++) {
    c.setCPerm(EPermS2R[i]);
    for (let j = 0; j < N_MOVES2; j++) {
      CornMult(c, moveCube[UD2STD[j]], d);
      CPermMove[i][j] = d.getCPermSym();
    }
  }
}

function initEPermMove() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_PERM_SYM; i++) {
    c.setEPerm(EPermS2R[i]);
    for (let j = 0; j < N_MOVES2; j++) {
      EdgeMult(c, moveCube[UD2STD[j]], d);
      EPermMove[i][j] = d.getEPermSym();
    }
  }
}

function initMPermMoveConj() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_MPERM; i++) {
    c.setMPerm(i);
    for (let j = 0; j < N_MOVES2; j++) {
      EdgeMult(c, moveCube[UD2STD[j]], d);
      MPermMove[i][j] = d.getMPerm();
    }
    for (let j = 0; j < 16; j++) {
      EdgeConjugate(c, SymMultInv[0][j], d);
      MPermConj[i][j] = d.getMPerm();
    }
  }
}

function initCombPMoveConj() {
  const c = new CubieCube();
  const d = new CubieCube();
  for (let i = 0; i < N_COMB; i++) {
    c.setCComb(i % 70);
    for (let j = 0; j < N_MOVES2; j++) {
      CornMult(c, moveCube[UD2STD[j]], d);
      CCombPMove[i][j] = d.getCComb() + 70 * (((P2_PARITY_MOVE >> j) & 1) ^ ((i / 70) | 0));
    }
    for (let j = 0; j < 16; j++) {
      CornConjugate(c, SymMultInv[0][j], d);
      CCombPConj[i][j] = d.getCComb() + 70 * ((i / 70) | 0);
    }
  }
}

function initRawSymPrun(PrunTable, RawMove, RawConj, SymMoveTable, SymState, PrunFlag, fullInit) {
  const SYM_SHIFT = PrunFlag & 0xf;
  const SYM_E2C = ((PrunFlag >> 4) & 1) === 1 ? SYM_E2C_MAGIC : 0;
  const IS_PHASE2 = ((PrunFlag >> 5) & 1) === 1;
  const INV_DEPTH = (PrunFlag >> 8) & 0xf;
  const MAX_DEPTH = (PrunFlag >> 12) & 0xf;
  const MIN_DEPTH = (PrunFlag >> 16) & 0xf;
  const SEARCH_DEPTH = fullInit ? MAX_DEPTH : MIN_DEPTH;

  const SYM_MASK = (1 << SYM_SHIFT) - 1;
  const ISTFP = RawMove === null;
  const N_RAW = ISTFP ? N_FLIP : RawMove.length;
  const N_SIZE = N_RAW * SymMoveTable.length;
  const N_MOVES_P = IS_PHASE2 ? 10 : 18;
  const NEXT_AXIS_MAGIC = N_MOVES_P === 10 ? 0x42 : 0x92492;

  let depth = getPruning(PrunTable, N_SIZE) - 1;
  let done = 0;

  if (depth === -1) {
    for (let i = 0; i < N_SIZE / 8 + 1; i++) {
      PrunTable[i] = 0x11111111;
    }
    setPruning(PrunTable, 0, 0 ^ 1);
    depth = 0;
    done = 1;
  }

  while (depth < SEARCH_DEPTH) {
    const mask = (depth + 1) * 0x11111111 ^ 0xffffffff;
    for (let i = 0; i < PrunTable.length; i++) {
      let val = PrunTable[i] ^ mask;
      val &= val >> 1;
      PrunTable[i] += val & (val >> 2) & 0x11111111;
    }

    const inv = depth > INV_DEPTH;
    const select = inv ? (depth + 2) : depth;
    const selArrMask = select * 0x11111111;
    const check = inv ? depth : (depth + 2);
    depth++;
    const xorVal = depth ^ (depth + 1);
    let val = 0;
    for (let i = 0; i < N_SIZE; i++, val >>= 4) {
      if ((i & 7) === 0) {
        val = PrunTable[i >> 3];
        if (!hasZero(val ^ selArrMask)) {
          i += 7;
          continue;
        }
      }
      if ((val & 0xf) !== select) {
        continue;
      }
      const raw = i % N_RAW;
      const sym = (i / N_RAW) | 0;
      let flip = 0;
      let fsym = 0;
      if (ISTFP) {
        flip = FlipR2S[raw];
        fsym = flip & 7;
        flip >>= 3;
      }

      for (let m = 0; m < N_MOVES_P; m++) {
        const symx0 = SymMoveTable[sym][m];
        let rawx;
        if (ISTFP) {
          rawx = FlipS2RF[FlipMove[flip][Sym8Move[(m << 3) | fsym]] ^ fsym ^ (symx0 & SYM_MASK)];
        } else {
          rawx = RawConj[RawMove[raw][m]][symx0 & SYM_MASK];
        }
        const symx = symx0 >> SYM_SHIFT;
        const idx = symx * N_RAW + rawx;
        const prun = getPruning(PrunTable, idx);
        if (prun !== check) {
          if (prun < depth - 1) {
            m += (NEXT_AXIS_MAGIC >> m) & 3;
          }
          continue;
        }
        done++;
        if (inv) {
          setPruning(PrunTable, i, xorVal);
          break;
        }
        setPruning(PrunTable, idx, xorVal);
        for (let j = 1, symState = SymState[symx]; (symState >>= 1) !== 0; j++) {
          if ((symState & 1) !== 1) {
            continue;
          }
          let idxx = symx * N_RAW;
          if (ISTFP) {
            idxx += FlipS2RF[FlipR2S[rawx] ^ j];
          } else {
            idxx += RawConj[rawx][j ^ ((SYM_E2C >> (j << 1)) & 3)];
          }
          if (getPruning(PrunTable, idxx) === check) {
            setPruning(PrunTable, idxx, xorVal);
            done++;
          }
        }
      }
    }
  }
}

function initTwistFlipPrun(fullInit) {
  initRawSymPrun(TwistFlipPrun, null, null, TwistMove, SymStateTwist, 0x19603, fullInit);
}
function initSliceTwistPrun(fullInit) {
  initRawSymPrun(UDSliceTwistPrun, UDSliceMove, UDSliceConj, TwistMove, SymStateTwist, 0x69603, fullInit);
}
function initSliceFlipPrun(fullInit) {
  initRawSymPrun(UDSliceFlipPrun, UDSliceMove, UDSliceConj, FlipMove, SymStateFlip, 0x69603, fullInit);
}
function initMCPermPrun(fullInit) {
  initRawSymPrun(MCPermPrun, MPermMove, MPermConj, CPermMove, SymStatePerm, 0x8ea34, fullInit);
}
function initPermCombPPrun(fullInit) {
  initRawSymPrun(EPermCCombPPrun, CCombPMove, CCombPConj, EPermMove, SymStatePerm, 0x7d824, fullInit);
}

let initLevel = 0;
export function initCoord(fullInit) {
  if (initLevel === 2 || (initLevel === 1 && !fullInit)) {
    return;
  }
  if (initLevel === 0) {
    initPermSym2Raw();
    initCPermMove();
    initEPermMove();
    initMPermMoveConj();
    initCombPMoveConj();
    initFlipSym2Raw();
    initTwistSym2Raw();
    initFlipMove();
    initTwistMove();
    initUDSliceMoveConj();
  }
  initMCPermPrun(fullInit);
  initPermCombPPrun(fullInit);
  initSliceTwistPrun(fullInit);
  initSliceFlipPrun(fullInit);
  initTwistFlipPrun(fullInit);
  initLevel = fullInit ? 2 : 1;
}

/** The phase-1 coordinate cube (twist/flip/slice with sym indices). */
export class CoordCube {
  constructor() {
    this.twist = 0;
    this.tsym = 0;
    this.flip = 0;
    this.fsym = 0;
    this.slice = 0;
    this.prun = 0;
    this.twistc = 0;
    this.flipc = 0;
  }

  set(node) {
    this.twist = node.twist;
    this.tsym = node.tsym;
    this.flip = node.flip;
    this.fsym = node.fsym;
    this.slice = node.slice;
    this.prun = node.prun;
    this.twistc = node.twistc;
    this.flipc = node.flipc;
  }

  calcPruning() {
    this.prun = Math.max(
      Math.max(
        getPruning(UDSliceTwistPrun, this.twist * N_SLICE + UDSliceConj[this.slice][this.tsym]),
        getPruning(UDSliceFlipPrun, this.flip * N_SLICE + UDSliceConj[this.slice][this.fsym]),
      ),
      Math.max(
        getPruning(TwistFlipPrun, (this.twistc >> 3) * 2048 | FlipS2RF[this.flipc ^ (this.twistc & 7)]),
        getPruning(TwistFlipPrun, this.twist * 2048 | FlipS2RF[(this.flip << 3) | (this.fsym ^ this.tsym)]),
      ),
    );
  }

  setWithPrun(cc, depth) {
    let twist = cc.getTwistSym();
    let flip = cc.getFlipSym();
    this.tsym = twist & 7;
    twist >>= 3;
    this.twist = twist;

    this.prun = getPruning(TwistFlipPrun, twist * 2048 | FlipS2RF[flip ^ this.tsym]);
    if (this.prun > depth) {
      return false;
    }

    this.fsym = flip & 7;
    flip >>= 3;
    this.flip = flip;

    this.slice = cc.getUDSlice();
    this.prun = Math.max(
      this.prun,
      Math.max(
        getPruning(UDSliceTwistPrun, twist * N_SLICE + UDSliceConj[this.slice][this.tsym]),
        getPruning(UDSliceFlipPrun, flip * N_SLICE + UDSliceConj[this.slice][this.fsym]),
      ),
    );
    if (this.prun > depth) {
      return false;
    }

    const pc = new CubieCube();
    CornConjugate(cc, 1, pc);
    EdgeConjugate(cc, 1, pc);
    const twistc = pc.getTwistSym();
    const flipc = pc.getFlipSym();
    this.twistc = twistc;
    this.flipc = flipc;
    this.prun = Math.max(
      this.prun,
      getPruning(TwistFlipPrun, (twistc >> 3) * 2048 | FlipS2RF[flipc ^ (twistc & 7)]),
    );

    return this.prun <= depth;
  }

  /** this = cc after move m (phase-1 coordinates); returns the new pruning. */
  doMovePrun(cc, m) {
    this.slice = UDSliceMove[cc.slice][m];

    let flip = FlipMove[cc.flip][Sym8Move[(m << 3) | cc.fsym]];
    this.fsym = (flip & 7) ^ cc.fsym;
    flip >>= 3;
    this.flip = flip;

    let twist = TwistMove[cc.twist][Sym8Move[(m << 3) | cc.tsym]];
    this.tsym = (twist & 7) ^ cc.tsym;
    twist >>= 3;
    this.twist = twist;

    this.prun = Math.max(
      Math.max(
        getPruning(UDSliceTwistPrun, twist * N_SLICE + UDSliceConj[this.slice][this.tsym]),
        getPruning(UDSliceFlipPrun, flip * N_SLICE + UDSliceConj[this.slice][this.fsym]),
      ),
      getPruning(TwistFlipPrun, twist * 2048 | FlipS2RF[(flip << 3) | (this.fsym ^ this.tsym)]),
    );
    return this.prun;
  }

  /** Conjugate-pruning move: this = cc after the conjugated move m. */
  doMovePrunConj(cc, m) {
    m = SymMove[3][m];
    const flipc = FlipMove[cc.flipc >> 3][Sym8Move[(m << 3) | (cc.flipc & 7)]] ^ (cc.flipc & 7);
    const twistc = TwistMove[cc.twistc >> 3][Sym8Move[(m << 3) | (cc.twistc & 7)]] ^ (cc.twistc & 7);
    this.flipc = flipc;
    this.twistc = twistc;
    return getPruning(TwistFlipPrun, (twistc >> 3) * 2048 | FlipS2RF[flipc ^ (twistc & 7)]);
  }
}
