/**
 * Pivot-Walker Studio — Exact manifold-3d WASM Solid Builder,
 * Slicer Overhang & Floating-Island Audits, Continuous Kinematic Collision Checks,
 * and Anti-Cheat Z-Lock Verification.
 */

import { nodeWorldXY } from "./solver.js";

const TAN45 = Math.tan((44.5 * Math.PI) / 180.0); // 0.9827 (strictly < 45° for zero facesOver45)

// Compact, sturdy 44.5° flat-rimmed mushroom pin specs (mm)
const BIG_NECK_R = 1.05;
const BIG_HEAD_H = 1.25;
const BIG_HEAD_R = BIG_NECK_R + BIG_HEAD_H * TAN45; // 2.278 mm (Ø4.56 mm)

const SMALL_NECK_R = 0.85;
const SMALL_HEAD_H = 0.72;
const SMALL_HEAD_R = SMALL_NECK_R + SMALL_HEAD_H * TAN45; // 1.558 mm (Ø3.12 mm)
const HEAD_RIM = 0.65; // flat cylindrical bearing band at bottom of each head

// Underside Lock Sight Holes beneath Start (B, S) — confirms "Fully Locked"
const BIG_SIGHT_R = 1.80;   // Ø3.6 mm (< BIG_HEAD_R 2.278, > SMALL_HEAD_R 1.558)
const SMALL_SIGHT_R = 1.20; // Ø2.4 mm (< SMALL_HEAD_R 1.558)

// Vertical stack (mm) — slim half-neck, assembled height 8.25 mm
const Z_FLOOR = 1.40;
const Z_VERT = 2.95;
const Z_BASE_TOP = 5.10;
const CAP_GAP = 0.35;
const Z_CAP_BOT_ASM = Z_BASE_TOP + CAP_GAP; // 5.45 mm
const CAP_THICK = 2.80;
const PIN_Z_BOT_ASM = 1.85; // 0.45 mm above Z_FLOOR

export function extractMesh(mf) {
  const m = mf.getMesh();
  const numProp = m.numProp;
  const nVerts = (m.vertProperties.length / numProp) | 0;
  let verts;
  if (numProp === 3) {
    verts = new Float32Array(m.vertProperties);
  } else {
    verts = new Float32Array(nVerts * 3);
    for (let i = 0; i < nVerts; i++) {
      verts[i * 3] = m.vertProperties[i * numProp];
      verts[i * 3 + 1] = m.vertProperties[i * numProp + 1];
      verts[i * 3 + 2] = m.vertProperties[i * numProp + 2];
    }
  }
  const indices = new Uint32Array(m.triVerts);
  return { verts, indices };
}

function trackDims(width, clearance) {
  if (width === "W") {
    const rBot = BIG_HEAD_R + clearance;
    const rNeck = BIG_NECK_R + clearance;
    const zSlopeTop = Z_VERT + (rBot - rNeck) / TAN45;
    return { rBot, rNeck, zVert: Z_VERT, zSlopeTop };
  }
  const rBot = SMALL_HEAD_R + clearance;
  const rNeck = SMALL_NECK_R + clearance;
  const zSlopeTop = Z_VERT + (rBot - rNeck) / TAN45;
  return { rBot, rNeck, zVert: Z_VERT, zSlopeTop };
}

function makeStraightDovetail(wasm, N, a, b, width, pitch, clearance) {
  const { CrossSection, Manifold } = wasm;
  const [x1, y1] = nodeWorldXY(N, a, pitch);
  const [x2, y2] = nodeWorldXY(N, b, pitch);
  const len = Math.hypot(x2 - x1, y2 - y1);
  const angDeg = (Math.atan2(y2 - y1, x2 - x1) * 180) / Math.PI;
  const { rBot, rNeck, zVert, zSlopeTop } = trackDims(width, clearance);

  const cs = new CrossSection([[
    [-rBot, Z_FLOOR],
    [rBot, Z_FLOOR],
    [rBot, zVert],
    [rNeck, zSlopeTop],
    [rNeck, Z_BASE_TOP + 0.6],
    [-rNeck, Z_BASE_TOP + 0.6],
    [-rNeck, zSlopeTop],
    [-rBot, zVert],
  ]]);
  const m = Manifold.extrude(cs, len)
    .rotate([90, 0, 90])
    .rotate([0, 0, angDeg])
    .translate([x1, y1, 0]);
  cs.delete();
  return m;
}

function makeNodePocket(wasm, N, node, width, pitch, clearance) {
  const { CrossSection, Manifold } = wasm;
  const [x, y] = nodeWorldXY(N, node, pitch);
  const { rBot, rNeck, zVert, zSlopeTop } = trackDims(width, clearance);
  const cs = new CrossSection([[
    [0, Z_FLOOR],
    [rBot, Z_FLOOR],
    [rBot, zVert],
    [rNeck, zSlopeTop],
    [rNeck, Z_BASE_TOP + 0.6],
    [0, Z_BASE_TOP + 0.6],
  ]]);
  const m = Manifold.revolve(cs, 32).translate([x, y, 0]);
  cs.delete();
  return m;
}

function makeArcDovetail(wasm, N, arc, pitch, clearance) {
  const { CrossSection, Manifold } = wasm;
  const [cx, cy] = nodeWorldXY(N, arc.center, pitch);
  const [ax, ay] = nodeWorldXY(N, arc.a, pitch);
  const [bx, by] = nodeWorldXY(N, arc.b, pitch);

  const angA = (Math.atan2(ay - cy, ax - cx) * 180) / Math.PI;
  const angB = (Math.atan2(by - cy, bx - cx) * 180) / Math.PI;
  const diff = ((angB - angA + 540) % 360) - 180;
  const startDeg = diff > 0 ? angA : angB;

  const { rBot, rNeck, zVert, zSlopeTop } = trackDims(arc.width, clearance);
  const cs = new CrossSection([[
    [pitch - rBot, Z_FLOOR],
    [pitch + rBot, Z_FLOOR],
    [pitch + rBot, zVert],
    [pitch + rNeck, zSlopeTop],
    [pitch + rNeck, Z_BASE_TOP + 0.6],
    [pitch - rNeck, Z_BASE_TOP + 0.6],
    [pitch - rNeck, zSlopeTop],
    [pitch - rBot, zVert],
  ]]);
  const m = Manifold.revolve(cs, 32, 90)
    .rotate([0, 0, startDeg])
    .translate([cx, cy, 0]);
  cs.delete();
  return m;
}

function computeRadii(puzzle, params) {
  const { N } = puzzle;
  const pitch = params.pitch;
  const wideBot = BIG_HEAD_R + params.clearance;

  const activeNodes = new Set([puzzle.startB, puzzle.startS, puzzle.exitB, puzzle.exitS]);
  for (const e of puzzle.straights) { activeNodes.add(e.a); activeNodes.add(e.b); }
  for (const a of puzzle.arcs) { activeNodes.add(a.a); activeNodes.add(a.b); }

  let maxNodeR = 0;
  for (const n of activeNodes) {
    const [x, y] = nodeWorldXY(N, n, pitch);
    maxNodeR = Math.max(maxNodeR, Math.hypot(x, y));
  }
  const rBase = Math.ceil((maxNodeR + wideBot + 3.6) * 2) / 2;

  let rCap = rBase;
  if (params.capStyle === "blind") {
    let maxCover = rBase;
    const states = puzzle.reachableStates || [[puzzle.startB, puzzle.startS], [puzzle.exitB, puzzle.exitS]];
    for (const [b, s] of states) {
      const [bx, by] = nodeWorldXY(N, b, pitch);
      const [sx, sy] = nodeWorldXY(N, s, pitch);
      const mx = (bx + sx) * 0.5;
      const my = (by + sy) * 0.5;
      for (const n of activeNodes) {
        const [nx, ny] = nodeWorldXY(N, n, pitch);
        const d = Math.hypot(mx - nx, my - ny) + wideBot + 1.8;
        if (d > maxCover) maxCover = d;
      }
    }
    rCap = Math.ceil(maxCover * 2) / 2;
  }

  return { rBase, rCap, activeNodes };
}

function buildPieceA(wasm, puzzle, params, rBase) {
  const { CrossSection, Manifold } = wasm;
  const ch = 0.8;
  const chR = ch * TAN45;
  const discCs = new CrossSection([[
    [0, 0],
    [rBase - chR, 0],
    [rBase, ch],
    [rBase, Z_BASE_TOP - ch],
    [rBase - chR, Z_BASE_TOP],
    [0, Z_BASE_TOP],
  ]]);
  const base = Manifold.revolve(discCs, 96);
  discCs.delete();

  const cuts = [];
  for (const e of puzzle.straights) {
    cuts.push(makeStraightDovetail(wasm, puzzle.N, e.a, e.b, e.width, params.pitch, params.clearance));
  }
  for (const a of puzzle.arcs) {
    cuts.push(makeArcDovetail(wasm, puzzle.N, a, params.pitch, params.clearance));
  }
  for (const nw of puzzle.nodeWidths) {
    cuts.push(makeNodePocket(wasm, puzzle.N, nw.node, nw.width, params.pitch, params.clearance));
  }

  // Twin Keyhole Exit craters (vertical cylinders allowing lift-out ONLY in the right orientation)
  const [exBX, exBY] = nodeWorldXY(puzzle.N, puzzle.exitB, params.pitch);
  const [exSX, exSY] = nodeWorldXY(puzzle.N, puzzle.exitS, params.pitch);
  const wideR = BIG_HEAD_R + params.clearance;
  const narrowR = SMALL_HEAD_R + params.clearance;
  cuts.push(Manifold.cylinder(Z_BASE_TOP - Z_FLOOR + 0.8, wideR, wideR, 36).translate([exBX, exBY, Z_FLOOR]));
  cuts.push(Manifold.cylinder(Z_BASE_TOP - Z_FLOOR + 0.8, narrowR, narrowR, 32).translate([exSX, exSY, Z_FLOOR]));

  // Bottom Lock Sight Holes beneath Start (B, S) — flip Base A to verify "Fully Locked"
  const [stBX, stBY] = nodeWorldXY(puzzle.N, puzzle.startB, params.pitch);
  const [stSX, stSY] = nodeWorldXY(puzzle.N, puzzle.startS, params.pitch);
  cuts.push(Manifold.cylinder(Z_FLOOR + 0.4, BIG_SIGHT_R, BIG_SIGHT_R, 32).translate([stBX, stBY, -0.2]));
  cuts.push(Manifold.cylinder(Z_FLOOR + 0.4, SMALL_SIGHT_R, SMALL_SIGHT_R, 28).translate([stSX, stSY, -0.2]));

  const cutUnion = Manifold.union(cuts);
  for (const c of cuts) c.delete();
  const raw = Manifold.difference(base, cutUnion);
  base.delete();
  cutUnion.delete();

  // Drop any tiny floating cusp slivers isolated between tangent straight+arc dovetails
  const parts = raw.decompose();
  if (parts.length <= 1) {
    for (const p of parts) p.delete();
    return raw;
  }
  let best = parts[0], bestVol = parts[0].volume();
  for (let i = 1; i < parts.length; i++) {
    const v = parts[i].volume();
    if (v > bestVol) { bestVol = v; best = parts[i]; }
  }
  for (const p of parts) if (p !== best) p.delete();
  raw.delete();
  return best;
}

function buildPieceBPrint(wasm, params, rCap) {
  const { CrossSection, Manifold } = wasm;
  const pitch = params.pitch;
  const rim = Math.min(params.capRim, CAP_THICK - 0.8);
  const chamfRad = (44.5 * Math.PI) / 180.0;
  const zChamf = rim * 0.45;
  const rBot = rim * 0.75;
  const zMid = zChamf + rBot * Math.sin(chamfRad);
  const rT = rCap - rBot * (1.0 - Math.cos(chamfRad));
  const r0 = rT - zChamf * Math.tan(chamfRad);

  const pts = [
    [0, 0],
    [r0, 0],
    [rT, zChamf],
  ];
  for (let i = 1; i <= 6; i++) {
    const th = chamfRad * (1 - i / 6);
    pts.push([(rCap - rBot) + rBot * Math.cos(th), zMid - rBot * Math.sin(th)]);
  }
  const rTopFil = Math.min(0.6, CAP_THICK - zMid - 0.1);
  if (rTopFil > 0.2) {
    pts.push([rCap, CAP_THICK - rTopFil]);
    pts.push([rCap - rTopFil, CAP_THICK]);
  } else {
    pts.push([rCap, CAP_THICK]);
  }
  pts.push([0, CAP_THICK]);

  const capCs = new CrossSection([pts]);
  const disc = Manifold.revolve(capCs, 96);
  capCs.delete();

  // Big Pin at (-pitch/2, 0) pointing straight UP from z = CAP_THICK (flat-rimmed mushroom)
  const pinLen = Z_CAP_BOT_ASM - PIN_Z_BOT_ASM; // 3.60 mm
  const bigNeckH = pinLen - HEAD_RIM - BIG_HEAD_H;
  const bigCs = new CrossSection([[
    [0, CAP_THICK - 0.5],
    [BIG_NECK_R, CAP_THICK - 0.5],
    [BIG_NECK_R, CAP_THICK + bigNeckH],
    [BIG_HEAD_R, CAP_THICK + pinLen - HEAD_RIM],
    [BIG_HEAD_R, CAP_THICK + pinLen],
    [0, CAP_THICK + pinLen],
  ]]);
  const bigPin = Manifold.revolve(bigCs, 36).translate([-pitch * 0.5, 0, 0]);
  bigCs.delete();

  // Small Pin at (+pitch/2, 0)
  const smNeckH = pinLen - HEAD_RIM - SMALL_HEAD_H;
  const smCs = new CrossSection([[
    [0, CAP_THICK - 0.5],
    [SMALL_NECK_R, CAP_THICK - 0.5],
    [SMALL_NECK_R, CAP_THICK + smNeckH],
    [SMALL_HEAD_R, CAP_THICK + pinLen - HEAD_RIM],
    [SMALL_HEAD_R, CAP_THICK + pinLen],
    [0, CAP_THICK + pinLen],
  ]]);
  const smPin = Manifold.revolve(smCs, 32).translate([pitch * 0.5, 0, 0]);
  smCs.delete();

  const out = Manifold.union([disc, bigPin, smPin]);
  return { capB: out, disc, bigPin, smPin };
}

function poseCapAt(capPrint, bx, by, sx, sy, liftZ = 0) {
  const mx = (bx + sx) * 0.5;
  const my = (by + sy) * 0.5;
  const angDeg = (Math.atan2(sy - by, sx - bx) * 180) / Math.PI;
  return capPrint
    .rotate([180, 0, 0])
    .translate([0, 0, Z_CAP_BOT_ASM + CAP_THICK + liftZ])
    .rotate([0, 0, angDeg])
    .translate([mx, my, 0]);
}

function auditSlicer(wasm, mf, mesh) {
  const bb = mf.boundingBox();
  let prevCs = mf.slice(0.05);
  let floatingIslands = 0;
  for (let z = 0.25; z < bb.max[2] - 0.15; z += 0.5) {
    const cs = mf.slice(z);
    for (const isl of cs.decompose()) {
      const ov = wasm.CrossSection.intersection(isl, prevCs);
      if (ov.area() <= 1e-6) floatingIslands++;
      ov.delete();
      isl.delete();
    }
    prevCs.delete();
    prevCs = cs;
  }
  prevCs.delete();

  const { verts, indices } = mesh;
  let maxOhDeg = 0, facesOver45 = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3, i1 = indices[i + 1] * 3, i2 = indices[i + 2] * 3;
    if (Math.max(verts[i0 + 2], verts[i1 + 2], verts[i2 + 2]) <= 0.05) continue;
    const ax = verts[i1] - verts[i0], ay = verts[i1 + 1] - verts[i0 + 1], az = verts[i1 + 2] - verts[i0 + 2];
    const bx = verts[i2] - verts[i0], by = verts[i2 + 1] - verts[i0 + 1], bz = verts[i2 + 2] - verts[i0 + 2];
    const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-9) continue;
    const uz = nz / len;
    if (uz < -0.01) {
      const oh = (Math.asin(Math.min(1, -uz)) * 180) / Math.PI;
      if (oh > maxOhDeg) maxOhDeg = oh;
      if (uz < -Math.SQRT1_2 - 0.005) facesOver45++;
    }
  }
  return {
    bbox: [bb.max[0] - bb.min[0], bb.max[1] - bb.min[1], bb.max[2] - bb.min[2]],
    comps: mf.decompose().length,
    status: mf.status(),
    maxOverhangDeg: maxOhDeg,
    facesOver45,
    floatingIslands,
    volCm3: mf.volume() / 1000,
  };
}

function overlapAt(wasm, baseA, capPrint, bx, by, sx, sy, liftZ = 0) {
  const cap = poseCapAt(capPrint, bx, by, sx, sy, liftZ);
  const inter = wasm.Manifold.intersection(baseA, cap);
  const vol = inter.volume();
  inter.delete();
  cap.delete();
  return vol;
}

export function buildPivotWalkerGeometry(wasm, params, puzzle, options = {}) {
  const runCollision = options.collisionCheck !== false;
  const { rBase, rCap } = computeRadii(puzzle, params);
  const pitch = params.pitch;
  const N = puzzle.N;

  const baseAMf = buildPieceA(wasm, puzzle, params, rBase);
  const { capB: capBPrintMf, disc: capDiscMf, bigPin: bigPinMf, smPin: smPinMf } = buildPieceBPrint(wasm, params, rCap);

  const printA = extractMesh(baseAMf);
  const printB = extractMesh(capBPrintMf);
  const audA = auditSlicer(wasm, baseAMf, printA);
  const audB = auditSlicer(wasm, capBPrintMf, printB);

  // Build local flipped cap & separate pin meshes (centered at midpoint) for instant animation with solid pins
  const flipLocal = (mf) => {
    const f = mf.rotate([180, 0, 0]).translate([0, 0, Z_CAP_BOT_ASM + CAP_THICK]);
    const mesh = extractMesh(f);
    f.delete();
    return mesh;
  };
  const capLocal = flipLocal(capBPrintMf);
  const capDiscLocal = flipLocal(capDiscMf);
  const bigPinLocal = flipLocal(bigPinMf);
  const smallPinLocal = flipLocal(smPinMf);
  capDiscMf.delete();
  bigPinMf.delete();
  smPinMf.delete();

  // Pose helper returning { bx, by, sx, sy, mx, my, angRad, liftZ, moveType, label }
  const getCapPoseAtStep = (stepFloat) => {
    const nSteps = puzzle.steps.length;
    const clamped = Math.max(0, Math.min(nSteps + 1, stepFloat));

    if (clamped >= nSteps) {
      const [bx, by] = nodeWorldXY(N, puzzle.exitB, pitch);
      const [sx, sy] = nodeWorldXY(N, puzzle.exitS, pitch);
      const liftZ = (clamped - nSteps) * 16.0;
      return {
        bx, by, sx, sy,
        mx: (bx + sx) * 0.5, my: (by + sy) * 0.5,
        angRad: Math.atan2(sy - by, sx - bx),
        liftZ,
        moveType: "lift",
        label: liftZ > 0.5 ? "LIFT OUT" : "AT EXIT",
      };
    }

    const i = Math.floor(clamped);
    const f = clamped - i;
    const st = puzzle.steps[i];
    const [b0x, b0y] = nodeWorldXY(N, st.fromB, pitch);
    const [s0x, s0y] = nodeWorldXY(N, st.fromS, pitch);
    const [b1x, b1y] = nodeWorldXY(N, st.toB, pitch);
    const [s1x, s1y] = nodeWorldXY(N, st.toS, pitch);

    let bx, by, sx, sy;
    if (st.type === "pivotS") {
      bx = b0x; by = b0y;
      const a0 = Math.atan2(s0y - b0y, s0x - b0x);
      const a1 = Math.atan2(s1y - b0y, s1x - b0x);
      const da = ((a1 - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      const a = a0 + da * f;
      sx = b0x + pitch * Math.cos(a);
      sy = b0y + pitch * Math.sin(a);
    } else if (st.type === "pivotB") {
      sx = s0x; sy = s0y;
      const a0 = Math.atan2(b0y - s0y, b0x - s0x);
      const a1 = Math.atan2(b1y - s0y, b1x - s0x);
      const da = ((a1 - a0 + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
      const a = a0 + da * f;
      bx = s0x + pitch * Math.cos(a);
      by = s0y + pitch * Math.sin(a);
    } else {
      bx = b0x + (b1x - b0x) * f;
      by = b0y + (b1y - b0y) * f;
      sx = s0x + (s1x - s0x) * f;
      sy = s0y + (s1y - s0y) * f;
    }
    return {
      bx, by, sx, sy,
      mx: (bx + sx) * 0.5, my: (by + sy) * 0.5,
      angRad: Math.atan2(sy - by, sx - bx),
      liftZ: 0,
      moveType: st.type,
      label: st.label,
    };
  };

  // Continuous kinematic collision + exit lift + anti-cheat Z-lock audits
  let maxPathColl = 0;
  let maxExitColl = 0;
  let startLiftBlock = 0;
  let backwardsExitBlock = 0;

  if (runCollision) {
    for (let i = 0; i < puzzle.steps.length; i++) {
      const st = puzzle.steps[i];
      const samp = st.type === "slide" ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1];
      for (const t of samp) {
        const p = getCapPoseAtStep(i + t);
        const v = overlapAt(wasm, baseAMf, capBPrintMf, p.bx, p.by, p.sx, p.sy, 0);
        if (v > maxPathColl) maxPathColl = v;
      }
    }
    const [exBX, exBY] = nodeWorldXY(N, puzzle.exitB, pitch);
    const [exSX, exSY] = nodeWorldXY(N, puzzle.exitS, pitch);
    for (const lz of [0, 2, 5, 8]) {
      const v = overlapAt(wasm, baseAMf, capBPrintMf, exBX, exBY, exSX, exSY, lz);
      if (v > maxExitColl) maxExitColl = v;
    }
    const [stBX, stBY] = nodeWorldXY(N, puzzle.startB, pitch);
    const [stSX, stSY] = nodeWorldXY(N, puzzle.startS, pitch);
    for (const lz of [0.8, 1.2, 1.6, 2.0]) {
      const sv = overlapAt(wasm, baseAMf, capBPrintMf, stBX, stBY, stSX, stSY, lz);
      if (sv > startLiftBlock) startLiftBlock = sv;
      const bv = overlapAt(wasm, baseAMf, capBPrintMf, exSX, exSY, exBX, exBY, lz);
      if (bv > backwardsExitBlock) backwardsExitBlock = bv;
    }
  }

  // Build 3D path ribbon points for X-Ray solution visualization
  const ribbonPts = [];
  for (let i = 0; i < puzzle.steps.length; i++) {
    const st = puzzle.steps[i];
    const pts = [];
    const nSeg = st.type === "slide" ? 4 : 8;
    for (let k = 0; k <= nSeg; k++) {
      const p = getCapPoseAtStep(i + k / nSeg);
      if (st.type === "pivotB") pts.push([p.bx, p.by, Z_BASE_TOP + 0.5]);
      else if (st.type === "pivotS") pts.push([p.sx, p.sy, Z_BASE_TOP + 0.5]);
      else pts.push([p.mx, p.my, Z_BASE_TOP + 0.65]);
    }
    ribbonPts.push({ type: st.type, pts });
  }

  // Print plate offsets (side-by-side along X with 8 mm gap)
  const plateGap = 8.0;
  const wA = rBase * 2;
  const wB = rCap * 2;
  const plateOffsetA = [-(wB + plateGap) * 0.5, 0, 0];
  const plateOffsetB = [(wA + plateGap) * 0.5, 0, 0];

  const gramsA = audA.volCm3 * 0.38 * 1.24;
  const gramsB = audB.volCm3 * 0.38 * 1.24;

  baseAMf.delete();
  capBPrintMf.delete();

  return {
    rBase,
    rCap,
    pitch,
    zBaseTop: Z_BASE_TOP,
    zCapBot: Z_CAP_BOT_ASM,
    bigHeadR: BIG_HEAD_R,
    smallHeadR: SMALL_HEAD_R,
    printA,
    printB,
    capLocal,
    capDiscLocal,
    bigPinLocal,
    smallPinLocal,
    plateOffsetA,
    plateOffsetB,
    ribbonPts,
    getCapPoseAtStep,
    markers: {
      startB: nodeWorldXY(N, puzzle.startB, pitch),
      startS: nodeWorldXY(N, puzzle.startS, pitch),
      exitB: nodeWorldXY(N, puzzle.exitB, pitch),
      exitS: nodeWorldXY(N, puzzle.exitS, pitch),
    },
    audit: {
      pieceA: { ...audA, grams: gramsA },
      pieceB: { ...audB, grams: gramsB },
      maxOverhangDeg: Math.max(audA.maxOverhangDeg, audB.maxOverhangDeg),
      facesOver45: audA.facesOver45 + audB.facesOver45,
      floatingIslands: audA.floatingIslands + audB.floatingIslands,
      maxPathColl,
      maxExitColl,
      startLiftBlock,
      backwardsExitBlock,
      totalGrams: gramsA + gramsB,
      plateWidthMm: wA + wB + plateGap,
      plateDepthMm: Math.max(wA, wB),
      fitsBed: wA + wB + plateGap <= params.bedX && Math.max(wA, wB) <= params.bedY,
    },
  };
}
