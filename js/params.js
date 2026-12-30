/**
 * Pivot-Walker Studio — Parameters, Boards, Presets, URL Hash & JSON Persistence.
 */

export const APP_VERSION = "1.2.0";

export const BOARDS = [
  { id: "oct4",  label: "4×4 Oct",  N: 4, octagon: true,  nodeCount: 12, stateCount: 32 },
  { id: "grid4", label: "4×4 Full", N: 4, octagon: false, nodeCount: 16, stateCount: 48 },
  { id: "oct5",  label: "5×5 Oct",  N: 5, octagon: true,  nodeCount: 21, stateCount: 64 },
  { id: "grid5", label: "5×5 Full", N: 5, octagon: false, nodeCount: 25, stateCount: 80 },
];

export const BOARD_MAP = Object.fromEntries(BOARDS.map((b) => [b.id, b]));

export const DEFAULT_PARAMS = {
  name: "pivot_walker",
  board: "oct5",
  pitch: 15.0,
  clearance: 0.30,
  capStyle: "blind",      // "blind" | "compact"
  capRim: 1.8,            // 1.0..2.6 mm rounded edge
  seed: 2026,
  minLevel: 0,
  bedX: 256,
  bedY: 256,
};

export function minSafePitch(clearance = 0.30) {
  const c = clamp(Number.isFinite(Number(clearance)) ? Number(clearance) : 0.30, 0.20, 0.40);
  return Math.max(15.0, Math.ceil(((2.278 + c) / 0.174) * 2) / 2);
}

export const PRESETS = [
  {
    id: "pocket",
    label: "Pocket 12",
    desc: "Compact palm-size · ~25 min",
    tip: "Compact 12-node octagon with a full blind lid — fast print to test fit and feel.",
    params: { board: "oct4", pitch: 15.0, clearance: 0.30, capStyle: "blind", capRim: 1.6, seed: 104 },
  },
  {
    id: "classic",
    label: "Classic 4×4",
    desc: "Full square · blind lid",
    tip: "All 16 spots in a 4×4 grid with a full blind lid hiding every track.",
    params: { board: "grid4", pitch: 15.0, clearance: 0.30, capStyle: "blind", capRim: 1.8, seed: 404 },
  },
  {
    id: "compass",
    label: "Compass 21",
    desc: "Sweet-spot blind maze",
    tip: "21-node octagon balancing deep alternating-hinge paths with a comfortable grip lid.",
    params: { board: "oct5", pitch: 15.0, clearance: 0.30, capStyle: "blind", capRim: 1.8, seed: 2026 },
  },
  {
    id: "labyrinth",
    label: "Labyrinth 5×5",
    desc: "Deepest 25-node grid",
    tip: "Maximum 25-node grid with compact puck cap — longest possible paths.",
    params: { board: "grid5", pitch: 15.0, clearance: 0.30, capStyle: "compact", capRim: 2.0, seed: 505 },
  },
];

export function clampParams(raw) {
  const p = { ...DEFAULT_PARAMS, ...(raw || {}) };
  p.name = String(p.name || "pivot_walker").replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48) || "pivot_walker";
  p.board = BOARD_MAP[p.board] ? p.board : "oct5";
  p.clearance = round2(clamp(Number.isFinite(Number(p.clearance)) ? Number(p.clearance) : 0.30, 0.20, 0.40));
  const floor = minSafePitch(p.clearance);
  p.pitch = round2(clamp(Number.isFinite(Number(p.pitch)) ? Number(p.pitch) : 15.0, floor, 22.0));
  p.capStyle = p.capStyle === "compact" ? "compact" : "blind";
  p.capRim = round2(clamp(Number.isFinite(Number(p.capRim)) ? Number(p.capRim) : 1.8, 1.0, 2.6));
  p.seed = Math.abs(Math.round(Number(p.seed) || 0)) % 999999999;
  const ml = Math.round(Number(p.minLevel) || 0);
  p.minLevel = ml >= 4 ? clamp(ml, 4, 48) : 0;
  p.bedX = Math.round(clamp(Number(p.bedX) || 256, 100, 600));
  p.bedY = Math.round(clamp(Number(p.bedY) || 256, 100, 600));
  return p;
}

export function puzzleKey(p) {
  return `${p.board}|${p.seed}`;
}

export function paramsToHash(params) {
  const p = clampParams(params);
  const q = new URLSearchParams();
  q.set("b", p.board);
  q.set("p", String(p.pitch));
  q.set("c", String(p.clearance));
  q.set("cs", p.capStyle);
  q.set("cr", String(p.capRim));
  q.set("seed", String(p.seed));
  if (p.minLevel >= 4) q.set("ml", String(p.minLevel));
  if (p.name !== DEFAULT_PARAMS.name) q.set("name", p.name);
  return "#" + q.toString();
}

export function paramsFromHash(hashStr) {
  if (!hashStr || hashStr.length < 2) return null;
  const raw = hashStr.startsWith("#") ? hashStr.slice(1) : hashStr;
  const q = new URLSearchParams(raw);
  if (!q.has("b") && !q.has("seed") && !q.has("cs") && !q.has("ml")) return null;
  const out = { ...DEFAULT_PARAMS };
  if (q.has("b")) out.board = q.get("b");
  if (q.has("p")) out.pitch = Number(q.get("p"));
  if (q.has("c")) out.clearance = Number(q.get("c"));
  if (q.has("cs")) out.capStyle = q.get("cs");
  if (q.has("cr")) out.capRim = Number(q.get("cr"));
  if (q.has("seed")) out.seed = Number(q.get("seed"));
  if (q.has("ml")) out.minLevel = Number(q.get("ml"));
  if (q.has("name")) out.name = q.get("name");
  return clampParams(out);
}

export function serializeDesign(params, puzzle) {
  return JSON.stringify({
    format: "pivot-walker",
    version: APP_VERSION,
    params: clampParams(params),
    puzzle: puzzle
      ? {
          board: puzzle.board,
          N: puzzle.N,
          straights: puzzle.straights,
          arcs: puzzle.arcs,
          startB: puzzle.startB,
          startS: puzzle.startS,
          exitB: puzzle.exitB,
          exitS: puzzle.exitS,
        }
      : null,
  }, null, 2);
}

export function parseDesign(jsonText) {
  const obj = JSON.parse(jsonText);
  if (!obj || obj.format !== "pivot-walker") {
    throw new Error("Not a valid .pwalker design file.");
  }
  return {
    params: clampParams(obj.params),
    rawPuzzle: obj.puzzle || null,
  };
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function round2(v) {
  return Math.round(v * 100) / 100;
}
