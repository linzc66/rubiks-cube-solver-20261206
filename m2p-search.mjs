// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2015 Shuang Chen (original min2phase, Java).
// JavaScript port, modified 2026-12-07: translated from Java to
// dependency-free Node 22 modules for this entry. See LICENSE and NOTICE.
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option)
// any later version.

// Search: the two-phase IDA* search over the coordinate cubes.
//
// Hand-written JavaScript port of Chen Shuang's min2phase (GPL-3.0,
// https://github.com/cs0x7f/min2phase), Search.java (non-optimal path only;
// the OPTIMAL_SOLUTION / searchopt path is not needed for this bounty and
// is not ported). Deterministic: every budget is a probe/node count, the
// clock is never read.

import {
  CubieCube, moveCube, moveCubeSym, SymMove, SymMult, SymMultInv, SymMoveUD,
  getPermSymInv, getSkipMoves, urfMove, initCubie,
} from './m2p-cubie.mjs';
import {
  CoordCube, CPermMove, EPermMove, MPermMove, MPermConj, CCombPConj,
  MCPermPrun, EPermCCombPPrun, getPruning, initCoord,
} from './m2p-coord.mjs';
import { Perm2CombP, MPermInv } from './m2p-cubie.mjs';
import {
  UD2STD, STD2UD, CKMV2BIT, Solution, toCubieCube,
  MIN_P1LENGTH_PRE, MAX_DEPTH2, MAX_PRE_MOVES,
} from './m2p-util.mjs';
import { N_COMB, N_MPERM } from './m2p-coordconst.mjs';

const TRY_INVERSE = true;
const TRY_THREE_AXES = true;

export const VERBOSE = {
  USE_SEPARATOR: 0x1,
  INVERSE_SOLUTION: 0x2,
  APPEND_LENGTH: 0x4,
  OPTIMAL_SOLUTION: 0x8,
};

let _inited = false;
export function initSearchTables(fullInit) {
  if (_inited && !fullInit) return;
  initCubie();
  initCoord(fullInit);
  _inited = true;
}

export class Search {
  constructor() {
    this.move = new Int32Array(31);
    this.nodeUD = Array.from({ length: 21 }, () => new CoordCube());
    this.selfSym = 0;
    this.conjMask = 0;
    this.urfIdx = 0;
    this.length1 = 0;
    this.depth1 = 0;
    this.maxDep2 = 0;
    this.solLen = 0;
    this.sol = null;
    this.probe = 0;
    this.probeMax = 0;
    this.probeMin = 0;
    this.verbose = 0;
    this.valid1 = 0;
    this.allowShorter = false;
    this.cc = new CubieCube();
    this.urfCubieCube = Array.from({ length: 6 }, () => new CubieCube());
    this.urfCoordCube = Array.from({ length: 6 }, () => new CoordCube());
    this.phase1Cubie = Array.from({ length: 21 }, () => new CubieCube());
    this.preMoveCubes = Array.from({ length: MAX_PRE_MOVES + 1 }, () => new CubieCube());
    this.preMoves = new Int32Array(MAX_PRE_MOVES);
    this.preMoveLen = 0;
    this.maxPreMoves = 0;
    this.isRec = false;
  }

  /**
   * Solve a cube given as a 54-char facelet string (letters URFDLB).
   * Returns { moves } (standard move indices) or { error }.
   */
  solution(facelets, maxDepth, probeMax, probeMin, verbose) {
    const check = this.verify(facelets);
    if (check !== 0) {
      return { error: 'Error ' + Math.abs(check) };
    }
    this.solLen = maxDepth + 1;
    this.probe = 0;
    this.probeMax = probeMax;
    this.probeMin = Math.min(probeMin, probeMax);
    this.verbose = verbose;
    this.sol = null;
    this.isRec = false;

    initSearchTables(false);
    this.initSearch();

    const result = this.search();
    if (result === null) {
      return { error: 'Error 7' };
    }
    return { moves: result };
  }

  verify(facelets) {
    let count = 0;
    const f = new Int8Array(54);
    try {
      const center = [
        facelets.charAt(4), facelets.charAt(13), facelets.charAt(22),
        facelets.charAt(31), facelets.charAt(40), facelets.charAt(49),
      ];
      for (let i = 0; i < 54; i++) {
        f[i] = center.indexOf(facelets.charAt(i));
        if (f[i] === -1) return -1;
        count += 1 << (f[i] << 2);
      }
    } catch (e) {
      return -1;
    }
    if (count !== 0x999999) return -1;
    toCubieCube(f, this.cc);
    return this.cc.verify();
  }

  initSearch() {
    this.conjMask = (TRY_INVERSE ? 0 : 0x38) | (TRY_THREE_AXES ? 0 : 0x36);
    this.selfSym = this.cc.selfSymmetry();
    this.conjMask |= (Math.floor(this.selfSym / 65536) % 65536) !== 0 ? 0x12 : 0;
    this.conjMask |= (Math.floor(this.selfSym / 4294967296) % 65536) !== 0 ? 0x24 : 0;
    this.conjMask |= (Math.floor(this.selfSym / 281474976710656) % 65536) !== 0 ? 0x38 : 0;
    this.selfSym = this.selfSym % 281474976710656;
    this.maxPreMoves = this.conjMask > 7 ? 0 : MAX_PRE_MOVES;

    for (let i = 0; i < 6; i++) {
      this.urfCubieCube[i].copy(this.cc);
      this.urfCoordCube[i].setWithPrun(this.urfCubieCube[i], 20);
      this.cc.URFConjugate();
      if (i % 3 === 2) {
        this.cc.invCubieCube();
      }
    }
  }

  phase1PreMoves(maxl, lm, cc, ssym) {
    this.preMoveLen = this.maxPreMoves - maxl;
    if (this.isRec
      ? this.depth1 === this.length1 - this.preMoveLen
      : (this.preMoveLen === 0 || (((0x36FB7 >> lm) & 1) === 0))) {
      this.depth1 = this.length1 - this.preMoveLen;
      this.phase1Cubie[0] = cc;
      this.allowShorter = this.depth1 === MIN_P1LENGTH_PRE && this.preMoveLen !== 0;

      if (this.nodeUD[this.depth1 + 1].setWithPrun(cc, this.depth1)
        && this.phase1(this.nodeUD[this.depth1 + 1], ssym, this.depth1, -1) === 0) {
        return 0;
      }
    }

    if (maxl === 0 || this.preMoveLen + MIN_P1LENGTH_PRE >= this.length1) {
      return 1;
    }

    let skipMoves = getSkipMoves(ssym);
    if (maxl === 1 || this.preMoveLen + 1 + MIN_P1LENGTH_PRE >= this.length1) {
      skipMoves |= 0x36FB7;
    }

    lm = Math.trunc(lm / 3) * 3;
    for (let m = 0; m < 18; m++) {
      if (m === lm || m === lm - 9 || m === lm + 9) {
        m += 2;
        continue;
      }
      if ((this.isRec && m !== this.preMoves[this.maxPreMoves - maxl])
        || (skipMoves & (1 << m)) !== 0) {
        continue;
      }
      const target = this.preMoveCubes[maxl];
      // preMoveCubes[maxl] = moveCube[m] * cc (left multiplication).
      for (let cn = 0; cn < 8; cn++) {
        const oriA = moveCube[m].ca[cc.ca[cn] & 7] >> 3;
        const oriB = cc.ca[cn] >> 3;
        target.ca[cn] = (moveCube[m].ca[cc.ca[cn] & 7] & 7) | (((oriA + oriB) % 3) << 3);
      }
      for (let e = 0; e < 12; e++) {
        target.ea[e] = moveCube[m].ea[cc.ea[e] >> 1] ^ (cc.ea[e] & 1);
      }
      this.preMoves[this.maxPreMoves - maxl] = m;
      const ret = this.phase1PreMoves(maxl - 1, m, target, ssym & (moveCubeSym[m] | 0));
      if (ret === 0) {
        return 0;
      }
    }
    return 1;
  }

  search() {
    for (this.length1 = this.isRec ? this.length1 : 0; this.length1 < this.solLen; this.length1++) {
      this.maxDep2 = Math.min(MAX_DEPTH2, this.solLen - this.length1 - 1);
      for (this.urfIdx = this.isRec ? this.urfIdx : 0; this.urfIdx < 6; this.urfIdx++) {
        if ((this.conjMask & (1 << this.urfIdx)) !== 0) {
          continue;
        }
        if (this.phase1PreMoves(this.maxPreMoves, -30, this.urfCubieCube[this.urfIdx], this.selfSym & 0xffff) === 0) {
          return this.sol === null ? null : this.formatSolution();
        }
      }
    }
    return this.sol === null ? null : this.formatSolution();
  }

  /** Apply the URF conjugation (and reversal for urfIdx >= 3) to the moves. */
  formatSolution() {
    const raw = this.sol.toArray();
    const urf = this.sol.urfIdx;
    const out = [];
    if (urf < 3) {
      for (let s = 0; s < raw.length; s++) out.push(urfMove[urf][raw[s]]);
    } else {
      for (let s = raw.length - 1; s >= 0; s--) out.push(urfMove[urf][raw[s]]);
    }
    return out;
  }

  initPhase2Pre() {
    this.isRec = false;
    if (this.probe >= (this.sol === null ? this.probeMax : this.probeMin)) {
      return 0;
    }
    ++this.probe;

    for (let i = this.valid1; i < this.depth1; i++) {
      // phase1Cubie[i+1] = phase1Cubie[i] * moveCube[move[i]] (right mult).
      const src = this.phase1Cubie[i];
      const dst = this.phase1Cubie[i + 1];
      const mv = moveCube[this.move[i]];
      for (let cn = 0; cn < 8; cn++) {
        const oriA = src.ca[mv.ca[cn] & 7] >> 3;
        const oriB = mv.ca[cn] >> 3;
        dst.ca[cn] = (src.ca[mv.ca[cn] & 7] & 7) | (((oriA + oriB) % 3) << 3);
      }
      for (let e = 0; e < 12; e++) {
        dst.ea[e] = src.ea[mv.ea[e] >> 1] ^ (mv.ea[e] & 1);
      }
    }
    this.valid1 = this.depth1;

    let p2corn = this.phase1Cubie[this.depth1].getCPermSym();
    let p2csym = p2corn & 0xf;
    p2corn >>= 4;
    let p2edge = this.phase1Cubie[this.depth1].getEPermSym();
    let p2esym = p2edge & 0xf;
    p2edge >>= 4;
    let p2mid = this.phase1Cubie[this.depth1].getMPerm();
    let edgei = getPermSymInv(p2edge, p2esym, false);
    let corni = getPermSymInv(p2corn, p2csym, true);

    const lastMove = this.depth1 === 0 ? -1 : this.move[this.depth1 - 1];
    const lastPre = this.preMoveLen === 0 ? -1 : this.preMoves[this.preMoveLen - 1];

    let ret = 0;
    const p2switchMax = (this.preMoveLen === 0 ? 1 : 2) * (this.depth1 === 0 ? 1 : 2);
    for (let p2switch = 0, p2switchMask = (1 << p2switchMax) - 1;
      p2switch < p2switchMax; p2switch++) {
      if ((p2switchMask >> p2switch & 1) !== 0) {
        p2switchMask &= ~(1 << p2switch);
        ret = this.initPhase2(p2corn, p2csym, p2edge, p2esym, p2mid, edgei, corni);
        if (ret === 0 || ret > 2) {
          break;
        } else if (ret === 2) {
          p2switchMask &= 0x4 << p2switch;
        }
      }
      if (p2switchMask === 0) {
        break;
      }
      if ((p2switch & 1) === 0 && this.depth1 > 0) {
        const m = STD2UD[((lastMove / 3) | 0) * 3 + 1];
        this.move[this.depth1 - 1] = UD2STD[m] * 2 - this.move[this.depth1 - 1];

        p2mid = MPermMove[p2mid][m];
        p2corn = CPermMove[p2corn][SymMoveUD[p2csym][m]];
        p2csym = SymMult[p2corn & 0xf][p2csym];
        p2corn >>= 4;
        p2edge = EPermMove[p2edge][SymMoveUD[p2esym][m]];
        p2esym = SymMult[p2edge & 0xf][p2esym];
        p2edge >>= 4;
        corni = getPermSymInv(p2corn, p2csym, true);
        edgei = getPermSymInv(p2edge, p2esym, false);
      } else if (this.preMoveLen > 0) {
        const m = STD2UD[((lastPre / 3) | 0) * 3 + 1];
        this.preMoves[this.preMoveLen - 1] = UD2STD[m] * 2 - this.preMoves[this.preMoveLen - 1];

        p2mid = MPermInv[MPermMove[MPermInv[p2mid]][m]];
        p2corn = CPermMove[corni >> 4][SymMoveUD[corni & 0xf][m]];
        corni = (p2corn & ~0xf) | SymMult[p2corn & 0xf][corni & 0xf];
        p2corn = getPermSymInv(corni >> 4, corni & 0xf, true);
        p2csym = p2corn & 0xf;
        p2corn >>= 4;
        p2edge = EPermMove[edgei >> 4][SymMoveUD[edgei & 0xf][m]];
        edgei = (p2edge & ~0xf) | SymMult[p2edge & 0xf][edgei & 0xf];
        p2edge = getPermSymInv(edgei >> 4, edgei & 0xf, false);
        p2esym = p2edge & 0xf;
        p2edge >>= 4;
      }
    }
    if (this.depth1 > 0) {
      this.move[this.depth1 - 1] = lastMove;
    }
    if (this.preMoveLen > 0) {
      this.preMoves[this.preMoveLen - 1] = lastPre;
    }
    return ret === 0 ? 0 : 2;
  }

  initPhase2(p2corn, p2csym, p2edge, p2esym, p2mid, edgei, corni) {
    const prun = Math.max(
      getPruning(EPermCCombPPrun,
        (edgei >> 4) * N_COMB + CCombPConj[Perm2CombP[corni >> 4] & 0xff][SymMultInv[edgei & 0xf][corni & 0xf]]),
      Math.max(
        getPruning(EPermCCombPPrun,
          p2edge * N_COMB + CCombPConj[Perm2CombP[p2corn] & 0xff][SymMultInv[p2esym][p2csym]]),
        getPruning(MCPermPrun,
          p2corn * N_MPERM + MPermConj[p2mid][p2csym])));

    if (prun > this.maxDep2) {
      return prun - this.maxDep2;
    }

    let depth2;
    for (depth2 = this.maxDep2; depth2 >= prun; depth2--) {
      const ret = this.phase2(p2edge, p2esym, p2corn, p2csym, p2mid, depth2, this.depth1, 10);
      if (ret < 0) {
        break;
      }
      depth2 -= ret;
      this.solLen = 0;
      this.sol = new Solution();
      this.sol.setArgs(this.verbose, this.urfIdx, this.depth1);
      for (let i = 0; i < this.depth1 + depth2; i++) {
        this.sol.append(this.move[i]);
      }
      for (let i = this.preMoveLen - 1; i >= 0; i--) {
        this.sol.append(this.preMoves[i]);
      }
      this.solLen = this.sol.length;
    }

    if (depth2 !== this.maxDep2) {
      this.maxDep2 = Math.min(MAX_DEPTH2, this.solLen - this.length1 - 1);
      return this.probe >= this.probeMin ? 0 : 1;
    }
    return 1;
  }

  phase1(node, ssym, maxl, lm) {
    if (node.prun === 0 && maxl < 5) {
      if (this.allowShorter || maxl === 0) {
        this.depth1 -= maxl;
        const ret = this.initPhase2Pre();
        this.depth1 += maxl;
        return ret;
      }
      return 1;
    }

    const skipMoves = getSkipMoves(ssym);

    for (let axis = 0; axis < 18; axis += 3) {
      if (axis === lm || axis === lm - 9) {
        continue;
      }
      for (let power = 0; power < 3; power++) {
        const m = axis + power;

        if ((this.isRec && m !== this.move[this.depth1 - maxl])
          || (skipMoves !== 0 && (skipMoves & (1 << m)) !== 0)) {
          continue;
        }

        let prun = this.nodeUD[maxl].doMovePrun(node, m);
        if (prun > maxl) {
          break;
        } else if (prun === maxl) {
          continue;
        }

        prun = this.nodeUD[maxl].doMovePrunConj(node, m);
        if (prun > maxl) {
          break;
        } else if (prun === maxl) {
          continue;
        }

        this.move[this.depth1 - maxl] = m;
        this.valid1 = Math.min(this.valid1, this.depth1 - maxl);
        const ret = this.phase1(this.nodeUD[maxl], ssym & (moveCubeSym[m] | 0), maxl - 1, axis);
        if (ret === 0) {
          return 0;
        } else if (ret >= 2) {
          break;
        }
      }
    }
    return 1;
  }

  phase2(edge, esym, corn, csym, mid, maxl, depth, lm) {
    if (edge === 0 && corn === 0 && mid === 0) {
      return maxl;
    }
    const moveMask = CKMV2BIT[lm];
    for (let m = 0; m < 10; m++) {
      if ((moveMask >> m & 1) !== 0) {
        m += (0x42 >> m) & 3;
        continue;
      }
      const midx = MPermMove[mid][m];
      let cornx = CPermMove[corn][SymMoveUD[csym][m]];
      const csymx = SymMult[cornx & 0xf][csym];
      cornx >>= 4;
      let edgex = EPermMove[edge][SymMoveUD[esym][m]];
      const esymx = SymMult[edgex & 0xf][esym];
      edgex >>= 4;
      const edgei = getPermSymInv(edgex, esymx, false);
      const corni = getPermSymInv(cornx, csymx, true);

      let prun = getPruning(EPermCCombPPrun,
        (edgei >> 4) * N_COMB + CCombPConj[Perm2CombP[corni >> 4] & 0xff][SymMultInv[edgei & 0xf][corni & 0xf]]);
      if (prun > maxl + 1) {
        return maxl - prun + 1;
      } else if (prun >= maxl) {
        m += ((0x42 >> m) & 3) & (maxl - prun);
        continue;
      }
      prun = Math.max(
        getPruning(MCPermPrun, cornx * N_MPERM + MPermConj[midx][csymx]),
        getPruning(EPermCCombPPrun,
          edgex * N_COMB + CCombPConj[Perm2CombP[cornx] & 0xff][SymMultInv[esymx][csymx]]));
      if (prun >= maxl) {
        m += ((0x42 >> m) & 3) & (maxl - prun);
        continue;
      }
      const ret = this.phase2(edgex, esymx, cornx, csymx, midx, maxl - 1, depth + 1, m);
      if (ret >= 0) {
        this.move[depth] = UD2STD[m];
        return ret;
      }
      if (ret < -2) {
        break;
      }
      if (ret < -1) {
        m += (0x42 >> m) & 3;
      }
    }
    return -1;
  }
}
