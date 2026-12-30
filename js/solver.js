/**
 * Pivot-Walker Studio — Reversible State-Space Solver & Reverse Compass-Walk Evolver.
 *
 * Piece B holds two rigid conical mushroom pins spaced exactly 1 grid step apart:
 *   - Big Pin (B) fits WIDE tracks only.
 *   - Small Pin (S) fits both WIDE and NARROW tracks.
 *
 * Directed state (B, S) transitions symmetrically via:
 *   - pivotS: Small Pin swings ±90° around Big Pin along an arc centered at B (W or N)
 *   - pivotB: Big Pin swings ±90° around Small Pin along an arc centered at S (W only)
 *   - slide:  Collinear slide along a grid line where Big traverses W and Small traverses W/N
 *
 * Strict physical invariants:
 *   - exitS is NEVER touched by any Wide track (blocks lifting out backwards!)
 *   - Every node has track degree <= 3 (crisp walls & rock-solid Z-lock!)
 */

import { BOARD_MAP } from "./params.js";

function mulberry32(seed) {
  let a = (seed >>> 0) || 1;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function edgeKey(a, b) {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

function stateKey(b, s) {
  return b * 128 + s;
}

export function buildBoard(boardId) {
  const spec = BOARD_MAP[boardId] || BOARD_MAP.oct5;
  const N = spec.N;
  const active = new Uint8Array(N * N);
  const nodeId = (gx, gy) => gy * N + gx;
  const nodes = [];

  for (let gy = 0; gy < N; gy++) {
    for (let gx = 0; gx < N; gx++) {
      const isCorner = (gx === 0 || gx === N - 1) && (gy === 0 || gy === N - 1);
      if (spec.octagon && isCorner) continue;
      const id = nodeId(gx, gy);
      active[id] = 1;
      nodes.push(id);
    }
  }

  const allEdges = [];
  const states = [];
  for (let gy = 0; gy < N; gy++) {
    for (let gx = 0; gx < N; gx++) {
      const u = nodeId(gx, gy);
      if (!active[u]) continue;
      if (gx + 1 < N) {
        const v = nodeId(gx + 1, gy);
        if (active[v]) {
          allEdges.push([u, v]);
          states.push([u, v], [v, u]);
        }
      }
      if (gy + 1 < N) {
        const v = nodeId(gx, gy + 1);
        if (active[v]) {
          allEdges.push([u, v]);
          states.push([u, v], [v, u]);
        }
      }
    }
  }

  const cells = [];
  for (let cy = 0; cy < N - 1; cy++) {
    for (let cx = 0; cx < N - 1; cx++) {
      const bl = nodeId(cx, cy);
      const br = nodeId(cx + 1, cy);
      const tl = nodeId(cx, cy + 1);
      const tr = nodeId(cx + 1, cy + 1);
      const opts = [
        { center: bl, a: br, b: tl, cell: `${cx},${cy}` },
        { center: br, a: tr, b: bl, cell: `${cx},${cy}` },
        { center: tr, a: tl, b: br, cell: `${cx},${cy}` },
        { center: tl, a: bl, b: tr, cell: `${cx},${cy}` },
      ].filter((o) => active[o.center] && active[o.a] && active[o.b]);
      if (opts.length) cells.push(opts);
    }
  }

  return { id: spec.id, N, active, nodes, allEdges, states, cells };
}

export function nodeGridXY(N, id) {
  return [id % N, (id / N) | 0];
}

export function nodeWorldXY(N, id, pitch) {
  const gx = id % N;
  const gy = (id / N) | 0;
  const half = (N - 1) * 0.5;
  return [(gx - half) * pitch, (gy - half) * pitch];
}

function arcIdKey(arc) {
  return arc.a < arc.b ? `${arc.center}|${arc.a}|${arc.b}` : `${arc.center}|${arc.b}|${arc.a}`;
}

function buildArcMap(arcs) {
  const map = new Map();
  for (const arc of arcs) map.set(arcIdKey(arc), arc);
  return map;
}

function computeDegreesAndWidths(straightsMap, arcs) {
  const deg = new Map();
  const nodeW = new Map();
  const inc = (n, w) => {
    deg.set(n, (deg.get(n) || 0) + 1);
    if (w === "W") nodeW.set(n, "W");
    else if (!nodeW.has(n)) nodeW.set(n, "N");
  };
  for (const [k, w] of straightsMap.entries()) {
    const dash = k.indexOf("-");
    inc(Number(k.slice(0, dash)), w);
    inc(Number(k.slice(dash + 1)), w);
  }
  for (const arc of arcs) {
    inc(arc.a, arc.width);
    inc(arc.b, arc.width);
  }
  return { deg, nodeW };
}

function getNeighbors(N, active, straightsMap, arcMap, b, s) {
  const out = [];
  const bx = b % N, by = (b / N) | 0;
  const sx = s % N, sy = (s / N) | 0;
  const dxS = sx - bx, dyS = sy - by;

  for (const [nx, ny] of [[-dyS, dxS], [dyS, -dxS]]) {
    const s2x = bx + nx, s2y = by + ny;
    if (s2x < 0 || s2x >= N || s2y < 0 || s2y >= N) continue;
    const s2 = s2y * N + s2x;
    if (!active[s2]) continue;
    const k = s < s2 ? `${b}|${s}|${s2}` : `${b}|${s2}|${s}`;
    const arc = arcMap.get(k);
    if (arc) out.push({ b, s: s2, type: "pivotS", arc });
  }

  const dxB = bx - sx, dyB = by - sy;
  for (const [nx, ny] of [[-dyB, dxB], [dyB, -dxB]]) {
    const b2x = sx + nx, b2y = sy + ny;
    if (b2x < 0 || b2x >= N || b2y < 0 || b2y >= N) continue;
    const b2 = b2y * N + b2x;
    if (!active[b2]) continue;
    const k = b < b2 ? `${s}|${b}|${b2}` : `${s}|${b2}|${b}`;
    const arc = arcMap.get(k);
    if (arc && arc.width === "W") out.push({ b: b2, s, type: "pivotB", arc });
  }

  const fx = sx + dxS, fy = sy + dyS;
  if (fx >= 0 && fx < N && fy >= 0 && fy < N) {
    const w = fy * N + fx;
    if (active[w] && straightsMap.get(edgeKey(b, s)) === "W" && straightsMap.has(edgeKey(s, w))) {
      out.push({ b: s, s: w, type: "slide" });
    }
  }

  const rx = bx - dxS, ry = by - dyS;
  if (rx >= 0 && rx < N && ry >= 0 && ry < N) {
    const w = ry * N + rx;
    if (active[w] && straightsMap.get(edgeKey(w, b)) === "W" && straightsMap.has(edgeKey(b, s))) {
      out.push({ b: w, s: b, type: "slide" });
    }
  }

  return out;
}

function reverseBFS(board, straightsMap, arcMap, exitB, exitS) {
  const { N, active } = board;
  const startK = stateKey(exitB, exitS);
  const dist = new Map([[startK, 0]]);
  const parent = new Map();
  const q = [[exitB, exitS]];
  let head = 0;
  let deadEnds = 0;
  let farB = exitB, farS = exitS, farDist = 0;
  let farSafeB = -1, farSafeS = -1, farSafeDist = -1;

  while (head < q.length) {
    const [b, s] = q[head++];
    const k = stateKey(b, s);
    const d = dist.get(k);
    const nbrs = getNeighbors(N, active, straightsMap, arcMap, b, s);
    if (nbrs.length === 1 && k !== startK) deadEnds++;
    if (d > farDist) {
      farDist = d;
      farB = b;
      farS = s;
    }
    if (b !== exitB && d > farSafeDist) {
      farSafeDist = d;
      farSafeB = b;
      farSafeS = s;
    }
    for (const mv of nbrs) {
      const nk = stateKey(mv.b, mv.s);
      if (!dist.has(nk)) {
        dist.set(nk, d + 1);
        parent.set(nk, { nextB: b, nextS: s, moveType: mv.type });
        q.push([mv.b, mv.s]);
      }
    }
  }

  if (farSafeB >= 0) {
    farB = farSafeB;
    farS = farSafeS;
    farDist = farSafeDist;
  }

  const wrongK = stateKey(exitS, exitB);
  return {
    dist,
    parent,
    farB,
    farS,
    farDist,
    deadEnds,
    reachable: dist.size,
    wrongExitDist: dist.has(wrongK) ? dist.get(wrongK) : -1,
  };
}

function extractPathFromReverse(N, bfs, startB, startS, exitB, exitS) {
  const steps = [];
  let curB = startB, curS = startS;
  const exitK = stateKey(exitB, exitS);
  let guard = 0;

  while (stateKey(curB, curS) !== exitK && guard++ < 200) {
    const info = bfs.parent.get(stateKey(curB, curS));
    if (!info) return null;
    const toB = info.nextB, toS = info.nextS;
    const type = info.moveType;

    let label;
    if (type === "pivotS") {
      const [bx, by] = nodeGridXY(N, curB);
      const [s0x, s0y] = nodeGridXY(N, curS);
      const [s1x, s1y] = nodeGridXY(N, toS);
      const cross = (s0x - bx) * (s1y - by) - (s0y - by) * (s1x - bx);
      label = cross > 0 ? "Small CCW" : "Small CW";
    } else if (type === "pivotB") {
      const [sx, sy] = nodeGridXY(N, curS);
      const [b0x, b0y] = nodeGridXY(N, curB);
      const [b1x, b1y] = nodeGridXY(N, toB);
      const cross = (b0x - sx) * (b1y - sy) - (b0y - sy) * (b1x - sx);
      label = cross > 0 ? "Big CCW" : "Big CW";
    } else {
      const [b0x, b0y] = nodeGridXY(N, curB);
      const [b1x, b1y] = nodeGridXY(N, toB);
      const dx = b1x - b0x, dy = b1y - b0y;
      label = dx > 0 ? "Slide +X" : dx < 0 ? "Slide -X" : dy > 0 ? "Slide +Y" : "Slide -Y";
    }

    steps.push({ fromB: curB, fromS: curS, toB, toS, type, label });
    curB = toB;
    curS = toS;
  }

  let nPivotB = 0, nPivotS = 0, nSlide = 0;
  for (const st of steps) {
    if (st.type === "pivotB") nPivotB++;
    else if (st.type === "pivotS") nPivotS++;
    else nSlide++;
  }

  return { steps, len: steps.length, nPivotB, nPivotS, nSlide };
}

function buildReverseLabels(steps) {
  return steps.slice().reverse().map((st) => {
    if (st.label === "Small CCW") return "Small CW";
    if (st.label === "Small CW") return "Small CCW";
    if (st.label === "Big CCW") return "Big CW";
    if (st.label === "Big CW") return "Big CCW";
    if (st.label === "Slide +X") return "Slide -X";
    if (st.label === "Slide -X") return "Slide +X";
    if (st.label === "Slide +Y") return "Slide -Y";
    if (st.label === "Slide -Y") return "Slide +Y";
    return st.label;
  });
}

function scoreCandidate(bfs, pathInfo) {
  const mixMin = Math.min(pathInfo.nPivotB, pathInfo.nPivotS, pathInfo.nSlide);
  const wrongBonus = bfs.wrongExitDist > 0 && bfs.wrongExitDist < pathInfo.len ? 16 : 0;
  return (
    pathInfo.len * 18 +
    mixMin * 24 +
    (pathInfo.nPivotB >= 2 && pathInfo.nPivotS >= 2 && pathInfo.nSlide >= 2 ? 40 : 0) +
    bfs.deadEnds * 6 +
    wrongBonus +
    bfs.reachable * 0.6
  );
}

function finalizePuzzle(board, straightsMap, arcs, startB, startS, exitB, exitS) {
  const arcMap = buildArcMap(arcs);
  const bfs = reverseBFS(board, straightsMap, arcMap, exitB, exitS);
  const pathInfo = extractPathFromReverse(board.N, bfs, startB, startS, exitB, exitS);
  if (!pathInfo) return null;

  // Prune any disconnected or untraversable orphan tracks
  const usedStraights = new Set();
  const usedArcs = new Set();
  const reachableStates = [];
  for (const k of bfs.dist.keys()) {
    const b = (k / 128) | 0;
    const s = k - b * 128;
    reachableStates.push([b, s]);
    for (const mv of getNeighbors(board.N, board.active, straightsMap, arcMap, b, s)) {
      if (mv.type === "pivotS" || mv.type === "pivotB") {
        usedArcs.add(arcIdKey(mv.arc));
      } else if (mv.type === "slide") {
        if (mv.b === s) {
          usedStraights.add(edgeKey(b, s));
          usedStraights.add(edgeKey(s, mv.s));
        } else {
          usedStraights.add(edgeKey(mv.b, b));
          usedStraights.add(edgeKey(b, s));
        }
      }
    }
  }

  const prunedStraights = new Map();
  for (const [k, w] of straightsMap.entries()) {
    if (usedStraights.has(k)) prunedStraights.set(k, w);
  }
  const prunedArcs = arcs.filter((a) => usedArcs.has(arcIdKey(a)));

  const { deg, nodeW } = computeDegreesAndWidths(prunedStraights, prunedArcs);
  for (const [b, s] of reachableStates) {
    nodeW.set(b, "W");
    if (!nodeW.has(s)) nodeW.set(s, "N");
  }
  let maxDeg = 0;
  for (const d of deg.values()) if (d > maxDeg) maxDeg = d;

  return {
    board: board.id,
    N: board.N,
    straights: Array.from(prunedStraights.entries()).map(([k, width]) => {
      const dash = k.indexOf("-");
      return { a: Number(k.slice(0, dash)), b: Number(k.slice(dash + 1)), width };
    }),
    arcs: prunedArcs.map((a) => ({ center: a.center, a: a.a, b: a.b, width: a.width })),
    nodeWidths: Array.from(nodeW.entries()).map(([node, width]) => ({ node, width })),
    startB,
    startS,
    exitB,
    exitS,
    steps: pathInfo.steps,
    moves: pathInfo.steps.map((s) => s.label),
    reverseMoves: buildReverseLabels(pathInfo.steps),
    turns: pathInfo.len,
    nPivotB: pathInfo.nPivotB,
    nPivotS: pathInfo.nPivotS,
    nSlide: pathInfo.nSlide,
    deadEnds: bfs.deadEnds,
    reachable: bfs.reachable,
    totalStates: board.states.length,
    wrongExitDist: bfs.wrongExitDist,
    maxDeg,
    exitSIsNarrow: nodeW.get(exitS) !== "W",
    reachableStates,
  };
}

export function rebuildFromRawPuzzle(rawPuzzle) {
  const board = buildBoard(rawPuzzle.board || "oct5");
  const straightsMap = new Map();
  for (const e of rawPuzzle.straights || []) {
    straightsMap.set(edgeKey(e.a, e.b), e.width === "W" ? "W" : "N");
  }
  const arcs = (rawPuzzle.arcs || []).map((a) => ({
    center: a.center, a: a.a, b: a.b, width: a.width === "W" ? "W" : "N",
  }));
  const pz = finalizePuzzle(board, straightsMap, arcs, rawPuzzle.startB, rawPuzzle.startS, rawPuzzle.exitB, rawPuzzle.exitS);
  if (!pz) throw new Error("Saved Pivot-Walker maze is invalid or unsolvable.");
  return pz;
}

// Empirically calibrated from 40-seed Reverse Compass-Walk benchmarks per board (4.2-4.4 ms/seed)
const LEVEL_TABLE = {
  oct4:  { typicalLo: 12, typicalHi: 14, reliableMax: 15, maxAchievable: 18 },
  grid4: { typicalLo: 15, typicalHi: 21, reliableMax: 22, maxAchievable: 26 },
  oct5:  { typicalLo: 15, typicalHi: 19, reliableMax: 21, maxAchievable: 26 },
  grid5: { typicalLo: 17, typicalHi: 25, reliableMax: 27, maxAchievable: 34 },
};

export function estimateLevelRange(params) {
  const boardId = BOARD_MAP[params?.board] ? params.board : "oct5";
  const stats = LEVEL_TABLE[boardId];
  return {
    board: boardId,
    label: BOARD_MAP[boardId].label,
    ...stats,
    globalMax: Math.max(...Object.values(LEVEL_TABLE).map((x) => x.maxAchievable)),
  };
}

function walkCandidate(board, rng) {
  const { N, active, states } = board;
  const straightsMap = new Map();
  const arcs = [];
  const arcMap = new Map();
  const deg = new Map();
  const nodeW = new Map();

  const arcKey = (c, a, b) => (a < b ? `${c}|${a}|${b}` : `${c}|${b}|${a}`);
  const cellOfArc = (c, a, b) => {
    const cx = c % N, cy = (c / N) | 0;
    const ax = a % N, ay = (a / N) | 0;
    const bx = b % N, by = (b / N) | 0;
    return `${Math.min(cx, ax, bx)},${Math.min(cy, ay, by)}`;
  };
  const usedCells = new Set();

  const canAddEdge = (a, b, w, exitS) => {
    const k = edgeKey(a, b);
    const cur = straightsMap.get(k);
    if (cur) {
      if (w === "W" && cur === "N" && (a === exitS || b === exitS)) return false;
      return true;
    }
    if ((deg.get(a) || 0) >= 3 || (deg.get(b) || 0) >= 3) return false;
    if ((a === exitS || b === exitS) && w === "W") return false;
    return true;
  };
  const addEdge = (a, b, w) => {
    const k = edgeKey(a, b);
    const cur = straightsMap.get(k);
    if (cur) {
      if (w === "W" && cur === "N") {
        straightsMap.set(k, "W");
        nodeW.set(a, "W"); nodeW.set(b, "W");
      }
      return;
    }
    straightsMap.set(k, w);
    deg.set(a, (deg.get(a) || 0) + 1);
    deg.set(b, (deg.get(b) || 0) + 1);
    if (w === "W") { nodeW.set(a, "W"); nodeW.set(b, "W"); }
    else { if (!nodeW.has(a)) nodeW.set(a, "N"); if (!nodeW.has(b)) nodeW.set(b, "N"); }
  };

  const canAddArc = (center, a, b, w, exitS) => {
    const k = arcKey(center, a, b);
    const cur = arcMap.get(k);
    if (cur) {
      if (w === "W" && cur.width === "N" && (a === exitS || b === exitS)) return false;
      return true;
    }
    if (usedCells.has(cellOfArc(center, a, b))) return false;
    if ((deg.get(a) || 0) >= 3 || (deg.get(b) || 0) >= 3) return false;
    if ((a === exitS || b === exitS) && w === "W") return false;
    return true;
  };
  const addArc = (center, a, b, w) => {
    const k = arcKey(center, a, b);
    const cur = arcMap.get(k);
    if (cur) {
      if (w === "W" && cur.width === "N") {
        cur.width = "W";
        nodeW.set(a, "W"); nodeW.set(b, "W");
      }
      return;
    }
    const obj = { center, a, b, width: w };
    arcs.push(obj);
    arcMap.set(k, obj);
    usedCells.add(cellOfArc(center, a, b));
    deg.set(a, (deg.get(a) || 0) + 1);
    deg.set(b, (deg.get(b) || 0) + 1);
    if (w === "W") { nodeW.set(a, "W"); nodeW.set(b, "W"); }
    else { if (!nodeW.has(a)) nodeW.set(a, "N"); if (!nodeW.has(b)) nodeW.set(b, "N"); }
  };

  const [exitB, exitS] = states[Math.floor(rng() * states.length)];
  let curB = exitB, curS = exitS;
  const visited = new Set([stateKey(exitB, exitS)]);
  const visitedList = [[exitB, exitS]];
  const maxSteps = Math.max(18, Math.round(states.length * 0.65));
  let lastType = "";

  const collectCands = (b0, s0, prevType) => {
    const bx = b0 % N, by = (b0 / N) | 0;
    const sx = s0 % N, sy = (s0 / N) | 0;
    const dxS = sx - bx, dyS = sy - by;
    const dxB = bx - sx, dyB = by - sy;
    const cands = [];

    for (const [nx, ny] of [[-dyS, dxS], [dyS, -dxS]]) {
      const s2x = bx + nx, s2y = by + ny;
      if (s2x < 0 || s2x >= N || s2y < 0 || s2y >= N) continue;
      const s2 = s2y * N + s2x;
      if (!active[s2] || visited.has(stateKey(b0, s2))) continue;
      const w = (s0 === exitS || s2 === exitS) ? "N" : (rng() < 0.30 ? "W" : "N");
      if (canAddArc(b0, s0, s2, w, exitS)) {
        cands.push({ type: "pivotS", weight: prevType === "pivotS" ? 1.0 : 2.8, toB: b0, toS: s2, fn: () => addArc(b0, s0, s2, w) });
      }
    }

    for (const [nx, ny] of [[-dyB, dxB], [dyB, -dxB]]) {
      const b2x = sx + nx, b2y = sy + ny;
      if (b2x < 0 || b2x >= N || b2y < 0 || b2y >= N) continue;
      const b2 = b2y * N + b2x;
      if (!active[b2] || visited.has(stateKey(b2, s0))) continue;
      if (canAddArc(s0, b0, b2, "W", exitS)) {
        cands.push({ type: "pivotB", weight: prevType === "pivotB" ? 1.0 : 3.1, toB: b2, toS: s0, fn: () => addArc(s0, b0, b2, "W") });
      }
    }

    const fx = sx + dxS, fy = sy + dyS;
    if (fx >= 0 && fx < N && fy >= 0 && fy < N) {
      const wNode = fy * N + fx;
      if (active[wNode] && !visited.has(stateKey(s0, wNode))) {
        const wSW = (s0 === exitS || wNode === exitS) ? "N" : (rng() < 0.35 ? "W" : "N");
        const add1 = straightsMap.has(edgeKey(b0, s0)) ? 0 : 1;
        const add2 = straightsMap.has(edgeKey(s0, wNode)) ? 0 : 1;
        if (
          (deg.get(s0) || 0) + add1 + add2 <= 3 &&
          canAddEdge(b0, s0, "W", exitS) &&
          canAddEdge(s0, wNode, wSW, exitS)
        ) {
          cands.push({ type: "slide", weight: prevType === "slide" ? 0.9 : 2.7, toB: s0, toS: wNode, fn: () => { addEdge(b0, s0, "W"); addEdge(s0, wNode, wSW); } });
        }
      }
    }

    const rx = bx - dxS, ry = by - dyS;
    if (rx >= 0 && rx < N && ry >= 0 && ry < N) {
      const wNode = ry * N + rx;
      if (active[wNode] && !visited.has(stateKey(wNode, b0))) {
        const wBS = (b0 === exitS || s0 === exitS) ? "N" : (rng() < 0.35 ? "W" : "N");
        const add1 = straightsMap.has(edgeKey(wNode, b0)) ? 0 : 1;
        const add2 = straightsMap.has(edgeKey(b0, s0)) ? 0 : 1;
        if (
          (deg.get(b0) || 0) + add1 + add2 <= 3 &&
          canAddEdge(wNode, b0, "W", exitS) &&
          canAddEdge(b0, s0, wBS, exitS)
        ) {
          cands.push({ type: "slide", weight: prevType === "slide" ? 0.9 : 2.7, toB: wNode, toS: b0, fn: () => { addEdge(wNode, b0, "W"); addEdge(b0, s0, wBS); } });
        }
      }
    }
    return cands;
  };

  const pickWeighted = (cands) => {
    let tot = 0;
    for (const c of cands) tot += c.weight;
    let r = rng() * tot;
    for (const c of cands) { r -= c.weight; if (r <= 0) return c; }
    return cands[cands.length - 1];
  };

  for (let s = 0; s < maxSteps; s++) {
    const cands = collectCands(curB, curS, lastType);
    if (!cands.length) break;
    const pick = pickWeighted(cands);
    pick.fn();
    curB = pick.toB;
    curS = pick.toS;
    lastType = pick.type;
    visited.add(stateKey(curB, curS));
    visitedList.push([curB, curS]);
  }

  // Add reachable deceptive dead-end branches rooted on visited states (zero orphans)
  const extraBranches = 2 + Math.floor(rng() * 5);
  for (let k = 0; k < extraBranches; k++) {
    let [b0, s0] = visitedList[Math.floor(rng() * visitedList.length)];
    const branchLen = rng() < 0.5 ? 2 : 1;
    let prevType = "";
    for (let step = 0; step < branchLen; step++) {
      const cands = collectCands(b0, s0, prevType);
      if (!cands.length) break;
      const pick = pickWeighted(cands);
      pick.fn();
      b0 = pick.toB;
      s0 = pick.toS;
      prevType = pick.type;
      visited.add(stateKey(b0, s0));
      visitedList.push([b0, s0]);
    }
  }

  return { straightsMap, arcs, arcMap, exitB, exitS };
}

export function evolvePuzzle(params, opts = {}) {
  const board = buildBoard(params?.board || "oct5");
  const seed = Math.abs(Math.round(params?.seed ?? 2026)) >>> 0;
  const rng = mulberry32(seed ^ (board.N * 2654435761) ^ (board.nodes.length * 1597334677));

  const nTrials = board.id === "grid5" ? 280 : board.id === "oct5" ? 300 : 340;
  let best = null;
  let bestScore = -1;

  for (let trial = 0; trial < nTrials; trial++) {
    const { straightsMap, arcs, arcMap, exitB, exitS } = walkCandidate(board, rng);
    if (straightsMap.size + arcs.length < 3) continue;

    const bfs = reverseBFS(board, straightsMap, arcMap, exitB, exitS);
    if (bfs.farDist < 5) continue;
    const pathInfo = extractPathFromReverse(board.N, bfs, bfs.farB, bfs.farS, exitB, exitS);
    if (!pathInfo) continue;

    const hasMix = pathInfo.nPivotB >= 1 && pathInfo.nPivotS >= 1 && pathInfo.nSlide >= 1;
    const sc = scoreCandidate(bfs, pathInfo) + (hasMix ? 80 : -60);
    if (sc > bestScore) {
      bestScore = sc;
      best = { straightsMap, arcs, startB: bfs.farB, startS: bfs.farS, exitB, exitS, bfs, pathInfo };
    }
  }

  if (!best) {
    const [exitB, exitS] = board.states[0];
    const straightsMap = new Map([[edgeKey(exitB, exitS), "N"]]);
    return finalizePuzzle(board, straightsMap, [], exitB, exitS, exitB, exitS);
  }

  if (opts && opts.fastScreen) {
    return {
      turns: best.pathInfo.len,
      nPivotB: best.pathInfo.nPivotB,
      nPivotS: best.pathInfo.nPivotS,
      nSlide: best.pathInfo.nSlide,
      deadEnds: best.bfs.deadEnds,
    };
  }

  return finalizePuzzle(board, best.straightsMap, best.arcs, best.startB, best.startS, best.exitB, best.exitS);
}

function isBetter(a, b) {
  if (!b) return true;
  if (a.turns !== b.turns) return a.turns > b.turns;
  const mixA = Math.min(a.nPivotB || 0, a.nPivotS || 0, a.nSlide || 0);
  const mixB = Math.min(b.nPivotB || 0, b.nPivotS || 0, b.nSlide || 0);
  if (mixA !== mixB) return mixA > mixB;
  return (a.deadEnds || 0) > (b.deadEnds || 0);
}

export async function searchPuzzleForMinLevel(params, options = {}) {
  const minLevel = Math.max(0, Math.round(Number(options.minLevel) || 0));
  const maxAttempts = Math.max(1, Math.round(Number(options.maxAttempts) || 200));
  const nextSeed = typeof options.nextSeed === "function" ? options.nextSeed : null;
  const onProgress = typeof options.onProgress === "function" ? options.onProgress : null;
  const shouldStop = typeof options.shouldStop === "function" ? options.shouldStop : null;
  const yieldFn = typeof options.yieldFn === "function" ? options.yieldFn : null;

  const usedSeeds = new Set();
  if (params && Number.isFinite(Number(params.seed))) {
    usedSeeds.add(Math.abs(Math.round(Number(params.seed))) >>> 0);
  }

  let best = null;
  let attempts = 0;
  let cancelled = false;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    if (shouldStop && shouldStop()) {
      cancelled = true;
      break;
    }
    let seed;
    if (nextSeed) {
      seed = Math.abs(Math.round(Number(nextSeed(attempt)))) >>> 0;
    } else {
      do {
        seed = Math.floor(Math.random() * 999999) + 1;
      } while (usedSeeds.has(seed));
    }
    usedSeeds.add(seed);
    attempts = attempt;

    const pz = evolvePuzzle({ ...params, seed });
    if (isBetter(pz, best?.puzzle)) best = { seed, puzzle: pz };

    onProgress?.({
      attempt,
      maxAttempts,
      seed,
      turns: pz.turns,
      bestTurns: best.puzzle.turns,
      bestSeed: best.seed,
    });

    if (minLevel <= 0 || pz.turns >= minLevel) {
      return {
        puzzle: pz,
        seed,
        attempts: attempt,
        metTarget: true,
        cancelled: false,
        bestTurns: pz.turns,
      };
    }

    if (yieldFn) await yieldFn(attempt);
  }

  if (!best) return null;
  return {
    puzzle: best.puzzle,
    seed: best.seed,
    attempts,
    metTarget: best.puzzle.turns >= minLevel,
    cancelled,
    bestTurns: best.puzzle.turns,
  };
}
