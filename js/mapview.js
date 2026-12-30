/**
 * Pivot-Walker Studio — Crisp Top-Down 2D Track & Live Pin Position Map.
 */

import { nodeWorldXY } from "./solver.js";

export function drawTrackMapOnContext(ctx, x, y, w, h, puzzle, geom, stepFloat = 0, darkTheme = true) {
  if (!puzzle || !geom) return;
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;
  const span = geom.rBase * 2 + 6;
  const scale = Math.min(w, h) / span;
  const toP = (wx, wy) => [cx + wx * scale, cy - wy * scale];

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // Base disc background
  ctx.fillStyle = darkTheme ? "#16202B" : "#ECE7DC";
  ctx.strokeStyle = darkTheme ? "#3A5463" : "#94A3B8";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(cx, cy, geom.rBase * scale, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Straight tracks
  for (const e of puzzle.straights) {
    const [x1, y1] = toP(...nodeWorldXY(puzzle.N, e.a, geom.pitch));
    const [x2, y2] = toP(...nodeWorldXY(puzzle.N, e.b, geom.pitch));
    ctx.strokeStyle = e.width === "W" ? (darkTheme ? "#E0A952" : "#B87C24") : (darkTheme ? "#2DD4BF" : "#1F7A6E");
    ctx.lineWidth = e.width === "W" ? 7.5 * (scale / 3.2) : 4.2 * (scale / 3.2);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }

  // Curved 90° pivot arcs
  for (const a of puzzle.arcs) {
    const [ccx, ccy] = nodeWorldXY(puzzle.N, a.center, geom.pitch);
    const [ax, ay] = nodeWorldXY(puzzle.N, a.a, geom.pitch);
    const [bx, by] = nodeWorldXY(puzzle.N, a.b, geom.pitch);
    const angA = Math.atan2(-(ay - ccy), ax - ccx);
    const angB = Math.atan2(-(by - ccy), bx - ccx);
    const diff = ((angB - angA + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
    const [pcx, pcy] = toP(ccx, ccy);

    ctx.strokeStyle = a.width === "W" ? (darkTheme ? "#F472B6" : "#BE185D") : (darkTheme ? "#38BDF8" : "#0369A1");
    ctx.lineWidth = a.width === "W" ? 7.0 * (scale / 3.2) : 4.0 * (scale / 3.2);
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(pcx, pcy, geom.pitch * scale, angA, angA + diff, diff < 0);
    ctx.stroke();
  }

  // Underside Lock Sight Holes (Start)
  const [stBX, stBY] = toP(...nodeWorldXY(puzzle.N, puzzle.startB, geom.pitch));
  const [stSX, stSY] = toP(...nodeWorldXY(puzzle.N, puzzle.startS, geom.pitch));
  ctx.save();
  ctx.strokeStyle = "#3DD68C";
  ctx.lineWidth = 2;
  ctx.setLineDash([4, 3]);
  ctx.beginPath(); ctx.arc(stBX, stBY, 8.5, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(stSX, stSY, 6.5, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();

  // Exit craters
  const [exBX, exBY] = toP(...nodeWorldXY(puzzle.N, puzzle.exitB, geom.pitch));
  const [exSX, exSY] = toP(...nodeWorldXY(puzzle.N, puzzle.exitS, geom.pitch));
  ctx.strokeStyle = "#E0A952";
  ctx.lineWidth = 2.5;
  ctx.beginPath(); ctx.arc(exBX, exBY, 9, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "#2DD4BF";
  ctx.beginPath(); ctx.arc(exSX, exSY, 7, 0, Math.PI * 2); ctx.stroke();

  // Live pins + rigid bar
  const pose = geom.getCapPoseAtStep(stepFloat);
  const [pbx, pby] = toP(pose.bx, pose.by);
  const [psx, psy] = toP(pose.sx, pose.sy);
  ctx.strokeStyle = darkTheme ? "rgba(255,255,255,0.85)" : "#0F172A";
  ctx.lineWidth = 3;
  ctx.beginPath(); ctx.moveTo(pbx, pby); ctx.lineTo(psx, psy); ctx.stroke();

  ctx.fillStyle = "#E0A952";
  ctx.strokeStyle = "#0D0F14";
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(pbx, pby, 7.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  ctx.fillStyle = "#2DD4BF";
  ctx.beginPath(); ctx.arc(psx, psy, 5.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();

  ctx.restore();
}

export class TrackMapView {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.puzzle = null;
    this.geom = null;
    this.step = 0;
  }

  setData(puzzle, geom) {
    this.puzzle = puzzle;
    this.geom = geom;
    this.draw();
  }

  setStep(s) {
    this.step = s;
    this.draw();
  }

  draw() {
    const w = this.canvas.width, h = this.canvas.height;
    this.ctx.clearRect(0, 0, w, h);
    this.ctx.fillStyle = "#0E1218";
    this.ctx.fillRect(0, 0, w, h);
    drawTrackMapOnContext(this.ctx, 10, 10, w - 20, h - 20, this.puzzle, this.geom, this.step, true);
  }
}
