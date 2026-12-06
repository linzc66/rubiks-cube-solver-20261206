// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2015 Shuang Chen (original min2phase, Java).
// JavaScript port, modified 2026-12-07: translated from Java to
// dependency-free Node 22 modules for this entry. See LICENSE and NOTICE.
// This program is free software: you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation, either version 3 of the License, or (at your option)
// any later version.

// Coordinate sizes shared by the min2phase port's modules (kept apart from
// the coordinate tables themselves to avoid a circular import).
export const N_MOVES = 18;
export const N_MOVES2 = 10;
export const N_SLICE = 495;
export const N_TWIST = 2187;
export const N_TWIST_SYM = 324;
export const N_FLIP = 2048;
export const N_FLIP_SYM = 336;
export const N_PERM = 40320;
export const N_PERM_SYM = 2768;
export const N_MPERM = 24;
// N_COMB is 140 when USE_COMBP_PRUN is on (it is), else 70.
export const N_COMB = 140;
export const P2_PARITY_MOVE = 0xA5;
