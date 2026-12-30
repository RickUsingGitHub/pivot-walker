/**
 * Automated Engine & CAD Physics Test Suite for Pivot-Walker Studio.
 * Run: node tests/test_engine.mjs
 */

import assert from "node:assert/strict";
import Module from "../vendor/manifold.js";
import { DEFAULT_PARAMS, clampParams, paramsFromHash, paramsToHash, parseDesign, serializeDesign } from "../js/params.js";
import { estimateLevelRange, evolvePuzzle, rebuildFromRawPuzzle, searchPuzzleForMinLevel } from "../js/solver.js";
import { buildPivotWalkerGeometry } from "../js/geometry.js";
import { build3MF, buildBinarySTL, edgeCheck, mergeMeshes, translateMesh } from "../js/exporters.js";

async function main() {
  const wasm = await Module();
  wasm.setup();
  console.log("1. Manifold-3D WASM initialized OK");

  // --- Evolution across all 4 boards + invariants + determinism ---
  const checkNoOrphans = (pz, label) => {
    const eKey = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
    const aKey = (a) => (a.a < a.b ? `${a.center}|${a.a}|${a.b}` : `${a.center}|${a.b}|${a.a}`);
    const sMap = new Map(pz.straights.map((e) => [eKey(e.a, e.b), e.width]));
    const aMap = new Map(pz.arcs.map((a) => [aKey(a), a]));
    const usedS = new Set();
    const usedA = new Set();
    const N = pz.N;
    for (const [b, s] of pz.reachableStates) {
      const bx = b % N, by = (b / N) | 0;
      const sx = s % N, sy = (s / N) | 0;
      const dxS = sx - bx, dyS = sy - by;
      const dxB = bx - sx, dyB = by - sy;
      for (const [nx, ny] of [[-dyS, dxS], [dyS, -dxS]]) {
        const s2x = bx + nx, s2y = by + ny;
        if (s2x < 0 || s2x >= N || s2y < 0 || s2y >= N) continue;
        const k = aKey({ center: b, a: s, b: s2y * N + s2x });
        if (aMap.has(k)) usedA.add(k);
      }
      for (const [nx, ny] of [[-dyB, dxB], [dyB, -dxB]]) {
        const b2x = sx + nx, b2y = sy + ny;
        if (b2x < 0 || b2x >= N || b2y < 0 || b2y >= N) continue;
        const k = aKey({ center: s, a: b, b: b2y * N + b2x });
        if (aMap.has(k) && aMap.get(k).width === "W") usedA.add(k);
      }
      const fx = sx + dxS, fy = sy + dyS;
      if (fx >= 0 && fx < N && fy >= 0 && fy < N) {
        const w = fy * N + fx;
        if (sMap.get(eKey(b, s)) === "W" && sMap.has(eKey(s, w))) { usedS.add(eKey(b, s)); usedS.add(eKey(s, w)); }
      }
      const rx = bx - dxS, ry = by - dyS;
      if (rx >= 0 && rx < N && ry >= 0 && ry < N) {
        const w = ry * N + rx;
        if (sMap.get(eKey(w, b)) === "W" && sMap.has(eKey(b, s))) { usedS.add(eKey(w, b)); usedS.add(eKey(b, s)); }
      }
    }
    for (const e of pz.straights) assert.ok(usedS.has(eKey(e.a, e.b)), `${label} orphan straight ${e.a}-${e.b}`);
    for (const a of pz.arcs) assert.ok(usedA.has(aKey(a)), `${label} orphan arc c=${a.center} ${a.a}-${a.b}`);
  };

  for (const [board, seed] of [["oct4", 104], ["grid4", 404], ["oct5", 2026], ["grid5", 505]]) {
    const t0 = performance.now();
    const pz = evolvePuzzle({ board, seed });
    const dt = performance.now() - t0;
    assert.ok(pz.turns >= 8, `${board} too shallow: ${pz.turns}`);
    assert.equal(pz.exitSIsNarrow, true, `${board} exitS must be strictly Narrow`);
    assert.ok(pz.maxDeg <= 3, `${board} maxDeg ${pz.maxDeg} > 3`);
    checkNoOrphans(pz, `${board}:${seed}`);
    console.log(`   evolve ${board.padEnd(5)} seed=${seed}: LVL ${pz.turns} (${pz.nPivotB}B/${pz.nPivotS}S/${pz.nSlide}SL, ${pz.deadEnds} dead, ${pz.reachable}/${pz.totalStates} states) (${dt.toFixed(1)} ms)`);
  }
  for (const board of ["oct4", "grid4", "oct5", "grid5"]) {
    for (const seed of [11, 42, 777, 1337]) {
      checkNoOrphans(evolvePuzzle({ board, seed }), `${board}:${seed}`);
    }
  }
  const d1 = evolvePuzzle({ board: "oct5", seed: 777 });
  const d2 = evolvePuzzle({ board: "oct5", seed: 777 });
  assert.deepEqual(d1.moves, d2.moves, "evolution must be deterministic");
  console.log("2. Multi-board evolution, invariants & determinism OK");

  // --- Exact manifold-3d Geometry, Overhang, Floating Islands, Kinematic Collision & Z-Lock ---
  const configs = [
    ["oct4_blind",    { ...DEFAULT_PARAMS, board: "oct4", pitch: 15.0, capStyle: "blind", seed: 104 }],
    ["grid4_blind",   { ...DEFAULT_PARAMS, board: "grid4", pitch: 15.0, capStyle: "blind", seed: 404 }],
    ["oct5_blind",    { ...DEFAULT_PARAMS, board: "oct5", pitch: 15.0, capStyle: "blind", seed: 2026 }],
    ["grid5_compact", { ...DEFAULT_PARAMS, board: "grid5", pitch: 15.0, capStyle: "compact", seed: 505 }],
    ["clear_024",     { ...DEFAULT_PARAMS, board: "oct4", pitch: 15.0, clearance: 0.24, seed: 104 }],
    ["clear_040",     { ...DEFAULT_PARAMS, board: "oct4", pitch: 15.5, clearance: 0.40, seed: 104 }],
    ["grid5_clr040",  { ...DEFAULT_PARAMS, board: "grid5", pitch: 15.5, clearance: 0.40, capStyle: "compact", seed: 505 }],
  ];

  for (const [label, raw] of configs) {
    const p = clampParams(raw);
    const pz = evolvePuzzle(p);
    const g = buildPivotWalkerGeometry(wasm, p, pz, { collisionCheck: true });
    const a = g.audit;

    assert.equal(a.pieceA.status, "NoError");
    assert.equal(a.pieceB.status, "NoError");
    assert.equal(a.pieceA.comps, 1, `${label} Base A comps=${a.pieceA.comps}`);
    assert.equal(a.pieceB.comps, 1, `${label} Cap B comps=${a.pieceB.comps}`);
    assert.equal(edgeCheck(g.printA.indices).ok, true, `${label} Base A edgeCheck failed`);
    assert.equal(edgeCheck(g.printB.indices).ok, true, `${label} Cap B edgeCheck failed`);
    assert.ok(a.maxOverhangDeg <= 45.0, `${label} overhang ${a.maxOverhangDeg.toFixed(2)} > 45.0`);
    assert.equal(a.facesOver45, 0, `${label} has faces > 45 deg`);
    assert.equal(a.floatingIslands, 0, `${label} has ${a.floatingIslands} floating islands`);
    assert.equal(a.maxPathColl, 0, `${label} path collision ${a.maxPathColl}`);
    assert.equal(a.maxExitColl, 0, `${label} exit lift collision ${a.maxExitColl}`);
    assert.ok(a.startLiftBlock > 1.0, `${label} start Z-lock too weak: ${a.startLiftBlock}`);
    assert.ok(a.backwardsExitBlock > 1.0, `${label} backwards exit not blocked: ${a.backwardsExitBlock}`);
    assert.ok(g.capDiscLocal.verts.length > 0 && g.capDiscLocal.indices.length > 0, `${label} capDiscLocal empty`);
    assert.ok(g.bigPinLocal.verts.length > 0 && g.bigPinLocal.indices.length > 0, `${label} bigPinLocal empty`);
    assert.ok(g.smallPinLocal.verts.length > 0 && g.smallPinLocal.indices.length > 0, `${label} smallPinLocal empty`);

    // Verify underside Lock Sight Holes are cut cleanly through Base A's floor beneath Start (B, S)
    if (label === "oct4_blind" || label === "oct5_blind") {
      const baseMf = new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: g.printA.verts, triVerts: g.printA.indices }));
      const floorSlice = baseMf.slice(0.5);
      assert.ok(floorSlice.numVert() > 0, `${label} floor slice empty`);
      const probe = (xy) => {
        const dot = wasm.CrossSection.circle(0.4, 16).translate(xy);
        const ov = wasm.CrossSection.intersection(floorSlice, dot);
        const area = ov.area();
        dot.delete(); ov.delete();
        return area;
      };
      assert.equal(probe(g.markers.startB), 0, `${label} startB sight hole blocked`);
      assert.equal(probe(g.markers.startS), 0, `${label} startS sight hole blocked`);
      assert.ok(probe([g.rBase - 1.5, 0]) > 0.4, `${label} outer floor unexpectedly hollow`);
      floorSlice.delete();
      baseMf.delete();
    }

    console.log(
      `   [GEOM OK] ${label.padEnd(14)} Ø${(g.rBase * 2).toFixed(0)}/${(g.rCap * 2).toFixed(0)} ` +
      `oh=${a.maxOverhangDeg.toFixed(2)}° isl=${a.floatingIslands} coll=${a.maxPathColl.toFixed(4)} ` +
      `lock=${a.startLiftBlock.toFixed(1)}/${a.backwardsExitBlock.toFixed(1)} mm³`
    );

    if (label === "oct5_blind") {
      const stlA = buildBinarySTL(g.printA.verts, g.printA.indices, "Base A");
      assert.equal(stlA.byteLength, 84 + 50 * (g.printA.indices.length / 3));
      const plate = mergeMeshes([translateMesh(g.printA, g.plateOffsetA), translateMesh(g.printB, g.plateOffsetB)]);
      assert.equal(buildBinarySTL(plate.verts, plate.indices, "Plate").byteLength, 84 + 50 * (plate.indices.length / 3));
      const tmf = build3MF([
        { name: "Base A", verts: g.printA.verts, indices: g.printA.indices, colorHex: "#3A5463", offset: [100, 128, 0] },
        { name: "Cap B", verts: g.printB.verts, indices: g.printB.indices, colorHex: "#E0A952", offset: [180, 128, 0] },
      ], "Pivot-Walker Test");
      const bytes = new Uint8Array(tmf);
      assert.equal(bytes[0], 0x50);
      assert.equal(bytes[1], 0x4B);
      const text = new TextDecoder().decode(bytes);
      assert.ok(text.includes("3D/3dmodel.model") && text.includes('extruder" value="2"'));
      console.log(`3. Binary STL (${stlA.byteLength} B) & 3MF (${tmf.byteLength} B) exporters OK`);
    }
  }

  // --- URL Hash, JSON Round-Trip & Level Search ---
  const clampedHi = clampParams({ pitch: 15.0, clearance: 0.50 });
  assert.equal(clampedHi.clearance, 0.40, "clearance should clamp to 0.40 max");
  assert.equal(clampedHi.pitch, 15.5, "safe pitch floor should clamp to 15.5 at 0.40 clearance");
  const customP = clampParams({ ...DEFAULT_PARAMS, board: "grid5", pitch: 16.0, clearance: 0.36, capStyle: "compact", capRim: 1.8, seed: 888, minLevel: 24, name: "my_walker" });
  assert.deepEqual(paramsFromHash(paramsToHash(customP)), customP);

  const pz0 = evolvePuzzle(DEFAULT_PARAMS);
  const rebuilt = rebuildFromRawPuzzle(parseDesign(serializeDesign(DEFAULT_PARAMS, pz0)).rawPuzzle);
  assert.equal(rebuilt.turns, pz0.turns);
  assert.deepEqual(rebuilt.moves, pz0.moves);

  for (const board of ["oct4", "grid4", "oct5", "grid5"]) {
    const r = estimateLevelRange({ board });
    assert.ok(r.typicalLo <= r.typicalHi && r.typicalHi <= r.reliableMax && r.reliableMax <= r.maxAchievable);
  }
  const hit = await searchPuzzleForMinLevel({ board: "oct5", seed: 1 }, { minLevel: 19, maxAttempts: 60 });
  assert.equal(hit.metTarget, true);
  assert.ok(hit.puzzle.turns >= 19);
  assert.deepEqual(evolvePuzzle({ board: "oct5", seed: hit.seed }).moves, hit.puzzle.moves);

  const capped = await searchPuzzleForMinLevel({ board: "oct4", seed: 2 }, { minLevel: 40, maxAttempts: 5 });
  assert.equal(capped.metTarget, false);
  assert.equal(capped.attempts, 5);
  console.log(`4. Hash, JSON, level ranges & Min LVL retry OK (hit LVL ${hit.puzzle.turns} in ${hit.attempts} tries)`);

  console.log("\nALL PIVOT-WALKER ENGINE TESTS PASSED");
}

main().catch((err) => {
  console.error("TEST FAILED:", err);
  process.exit(1);
});
