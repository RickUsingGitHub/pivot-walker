/**
 * Pivot-Walker Studio — Main Controller.
 * Zero-build static ES modules running straight off GitHub Pages.
 */

import Module from "../vendor/manifold.js";
import {
  APP_VERSION, DEFAULT_PARAMS, PRESETS, clampParams, minSafePitch, paramsFromHash, paramsToHash,
  parseDesign, puzzleKey, serializeDesign,
} from "./params.js";
import { estimateLevelRange, evolvePuzzle, rebuildFromRawPuzzle, searchPuzzleForMinLevel } from "./solver.js";
import { buildPivotWalkerGeometry } from "./geometry.js";
import {
  build3MF, buildBinarySTL, mergeMeshes, renderSolutionCardCanvas,
  translateMesh, triggerDownload,
} from "./exporters.js";
import { StudioViewer } from "./viewer.js";
import { TrackMapView, drawTrackMapOnContext } from "./mapview.js";

const state = {
  wasm: null,
  params: { ...DEFAULT_PARAMS },
  puzzle: null,
  puzzleKeyStr: "",
  geom: null,
  viewer: null,
  map: null,
  playing: false,
  speed: 1.0,
  step: 0,
  spoilerOpen: false,
  lastTick: 0,
  rebuildTimer: 0,
  searching: false,
  searchCancel: false,
  searchToken: 0,
  lastSearchInfo: "",
};

const $ = (id) => document.getElementById(id);

function toast(msg, ms = 2600) {
  const el = $("toast");
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.remove("show"), ms);
}

function clampMinLevelToSettings() {
  const range = estimateLevelRange(state.params);
  if (state.params.minLevel > range.maxAchievable) {
    state.params.minLevel = range.maxAchievable >= 4 ? range.maxAchievable : 0;
  }
  return range;
}

function updateMinLevelUI() {
  const range = clampMinLevelToSettings();
  const slider = $("inp-minLevel");
  slider.max = String(range.maxAchievable);
  slider.value = String(state.params.minLevel >= 4 ? state.params.minLevel : 3);

  const valEl = $("val-minLevel");
  if (state.params.minLevel === 0) {
    valEl.textContent = "Off (any)";
    valEl.className = "min-lvl-val off";
  } else if (state.params.minLevel <= range.reliableMax) {
    valEl.textContent = `≥ ${state.params.minLevel}`;
    valEl.className = "min-lvl-val";
  } else {
    valEl.textContent = `≥ ${state.params.minLevel} · rare`;
    valEl.className = "min-lvl-val rare";
  }

  const sub = state.params.minLevel > range.reliableMax
    ? `Rare target (≤${range.reliableMax} hits fast; Stop anytime)`
    : range.board !== "grid5"
      ? `Fast retry ≤LVL ${range.reliableMax} · Switch to 5×5 Full for up to ~LVL ${range.globalMax}`
      : `Fast retry ≤LVL ${range.reliableMax} · Deepest board (~LVL ${range.globalMax})`;

  $("max-lvl-note").innerHTML =
    `Max for ${range.label}: <strong>~LVL ${range.maxAchievable}</strong> (typical ${range.typicalLo}–${range.typicalHi})` +
    `<div class="max-lvl-sub">${sub}</div>`;

  $("btn-evolve").classList.toggle("searching", state.searching);
  if (!state.searching) $("btn-evolve-label").textContent = "↻ Evolve New";
}

function cancelSearch() {
  if (!state.searching) return;
  state.searchCancel = true;
  state.searchToken++;
  state.searching = false;
  $("btn-evolve").classList.remove("searching");
  $("btn-evolve-label").textContent = "↻ Evolve New";
  $("build-meta").classList.remove("searching");
}

function syncControls() {
  const p = state.params;
  $("inp-seed").value = p.seed;
  updateMinLevelUI();
  const pitchFloor = minSafePitch(p.clearance);
  $("inp-pitch").min = String(pitchFloor);
  $("inp-pitch").value = String(p.pitch);
  $("val-pitch").textContent = `${p.pitch.toFixed(1)} mm`;
  $("inp-clearance").value = p.clearance;
  $("val-clearance").textContent = `${p.clearance.toFixed(2)} mm`;
  $("inp-capRim").value = p.capRim;
  $("val-capRim").textContent = `${p.capRim.toFixed(1)} mm`;

  document.querySelectorAll("#board-pills button").forEach((b) => {
    b.classList.toggle("active", b.dataset.board === p.board);
  });
  document.querySelectorAll("#cap-style-pills button").forEach((b) => {
    b.classList.toggle("active", b.dataset.cap === p.capStyle);
  });
  document.querySelectorAll(".preset-chip").forEach((c) => {
    const pr = PRESETS.find((x) => x.id === c.dataset.preset);
    c.classList.toggle("active", !!(pr && pr.params.board === p.board && pr.params.seed === p.seed));
  });
}

function updateStepReadout() {
  if (!state.puzzle || !state.geom) return;
  const maxS = state.puzzle.turns + 1;
  const cur = Math.round(state.step);
  $("step-label").textContent = cur === 0
    ? `Start · Step 0 / ${maxS}`
    : cur >= maxS
      ? `Unlocked · Step ${maxS} / ${maxS}`
      : `Step ${cur} / ${maxS}`;

  const tag = $("step-dir");
  if (cur === 0) {
    tag.textContent = "START";
    tag.className = "dir-tag";
  } else if (cur >= maxS) {
    tag.textContent = "LIFT OUT";
    tag.className = "dir-tag slide";
  } else {
    const st = state.puzzle.steps[Math.min(cur - 1, state.puzzle.steps.length - 1)];
    if (st.type === "pivotB") {
      tag.textContent = st.label.toUpperCase();
      tag.className = "dir-tag big";
    } else if (st.type === "pivotS") {
      tag.textContent = st.label.toUpperCase();
      tag.className = "dir-tag";
    } else {
      tag.textContent = st.label.toUpperCase();
      tag.className = "dir-tag slide";
    }
  }
}

function updateReadouts(buildMs = 0) {
  const pz = state.puzzle;
  const g = state.geom;
  if (!pz || !g) return;
  const a = g.audit;

  $("build-meta").textContent = `Seed ${state.params.seed} · LVL ${pz.turns}${state.lastSearchInfo} · ${buildMs.toFixed(0)} ms`;
  $("tel-level").textContent = `LVL ${pz.turns} · ${pz.nPivotB}B / ${pz.nPivotS}S / ${pz.nSlide}SL`;

  const locked = a.startLiftBlock > 1.0 && a.backwardsExitBlock > 1.0;
  $("tel-lock").textContent = locked ? "Z-LOCK ✓" : "CHECK LOCK";
  $("tel-lock").className = "t-badge " + (locked ? "pass" : "warn");

  $("tel-overhang").textContent = `≤ ${a.maxOverhangDeg.toFixed(1)}° ${a.facesOver45 === 0 ? "✓" : "⚠"}`;
  $("tel-overhang").className = "t-badge " + (a.facesOver45 === 0 ? "pass" : "warn");

  $("tel-islands").textContent = `${a.floatingIslands} ISLANDS ${a.floatingIslands === 0 ? "✓" : "⚠"}`;
  $("tel-islands").className = "t-badge " + (a.floatingIslands === 0 ? "pass" : "warn");

  const collOk = a.maxPathColl === 0 && a.maxExitColl === 0;
  $("tel-coll").textContent = `${a.maxPathColl.toFixed(3)} COLL ${collOk ? "✓" : "⚠"}`;
  $("tel-coll").className = "t-badge " + (collOk ? "pass" : "warn");

  const slider = $("step-slider");
  slider.max = String(pz.turns + 1);
  if (state.step > pz.turns + 1) state.step = pz.turns + 1;
  slider.value = String(state.step);
  updateStepReadout();

  $("size-note").textContent =
    `Base Ø${(g.rBase * 2).toFixed(0)} mm · Cap Ø${(g.rCap * 2).toFixed(0)} mm` +
    (state.params.capStyle === "blind" ? " (100% blind cover)" : " (compact puck)");

  $("audit-tbody").innerHTML = `
    <tr data-tip-title="Max Overhang" data-tip="Under 45° prints cleanly with supports off."><td>Max Overhang</td><td class="${a.pieceA.facesOver45 === 0 ? "good" : "bad"}">${a.pieceA.maxOverhangDeg.toFixed(1)}°</td><td class="${a.pieceB.facesOver45 === 0 ? "good" : "bad"}">${a.pieceB.maxOverhangDeg.toFixed(1)}°</td></tr>
    <tr data-tip-title="Floating Islands" data-tip="Should be 0 so nothing floats in mid-air."><td>Floating Islands</td><td class="${a.pieceA.floatingIslands === 0 ? "good" : "bad"}">${a.pieceA.floatingIslands}</td><td class="${a.pieceB.floatingIslands === 0 ? "good" : "bad"}">${a.pieceB.floatingIslands}</td></tr>
    <tr data-tip-title="Solid Pieces" data-tip="Should be 1 solid body per half."><td>Solid Pieces</td><td class="${a.pieceA.comps === 1 ? "good" : "bad"}">${a.pieceA.comps}</td><td class="${a.pieceB.comps === 1 ? "good" : "bad"}">${a.pieceB.comps}</td></tr>
    <tr data-tip-title="Volume" data-tip="Exact solid volume of each printed piece."><td>Volume</td><td>${a.pieceA.volCm3.toFixed(1)} cm³</td><td>${a.pieceB.volCm3.toFixed(1)} cm³</td></tr>
    <tr data-tip-title="Height" data-tip="Total height flat on the print bed."><td>Height</td><td>${a.pieceA.bbox[2].toFixed(1)} mm</td><td>${a.pieceB.bbox[2].toFixed(1)} mm</td></tr>
  `;
  $("audit-summary").innerHTML =
    `Path overlap: <strong style="color:${collOk ? "var(--teal)" : "var(--warn)"}">${a.maxPathColl.toFixed(4)} mm³</strong> · ` +
    `Est. PLA: <strong>~${a.totalGrams.toFixed(0)} g</strong> · ` +
    `Plate: <strong>${a.plateWidthMm.toFixed(0)}×${a.plateDepthMm.toFixed(0)} mm</strong> (${a.fitsBed ? "fits 256 bed" : "check bed"})`;

  $("moves-fwd").textContent = pz.moves.map((m, i) => `${i + 1}. ${m}`).join("  ·  ") + `  ·  ${pz.moves.length + 1}. Lift Out!`;
  $("moves-rev").textContent = pz.reverseMoves.map((m, i) => `${i + 1}. ${m}`).join("  ·  ");

  try { history.replaceState(null, "", paramsToHash(state.params)); } catch (_) {}
}

function rebuild({ forceEvolve = false, refit = false, customPuzzle = null } = {}) {
  if (!state.wasm) return;
  const t0 = performance.now();
  state.params = clampParams(state.params);
  const key = puzzleKey(state.params);
  if (customPuzzle) {
    state.puzzle = customPuzzle;
    state.puzzleKeyStr = key;
  } else if (forceEvolve || !state.puzzle || state.puzzleKeyStr !== key) {
    state.puzzle = evolvePuzzle(state.params);
    state.puzzleKeyStr = key;
    state.step = 0;
  }
  state.geom = buildPivotWalkerGeometry(state.wasm, state.params, state.puzzle, { collisionCheck: true });
  state.viewer.setGeometry(state.geom);
  state.viewer.setSolveStep(state.step);
  if (refit) state.viewer.fitView(true);
  state.map.setData(state.puzzle, state.geom);
  state.map.setStep(state.step);
  syncControls();
  updateReadouts(performance.now() - t0);
}

function scheduleRebuild(delay = 140) {
  clearTimeout(state.rebuildTimer);
  state.rebuildTimer = setTimeout(() => rebuild({ refit: false }), delay);
}

function setView(view) {
  document.querySelectorAll("#view-pills .pill").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  state.viewer.setViewMode(view, true);
}

function stopPlayback() {
  state.playing = false;
  $("play-icon").textContent = "▶";
}

function togglePlayback() {
  if (state.playing) { stopPlayback(); return; }
  if (state.viewer.viewMode !== "sealed") setView("sealed");
  if (!state.viewer.xray) { state.viewer.setXray(true); $("btn-xray").classList.add("active"); }
  if (state.step >= state.puzzle.turns + 0.95) state.step = 0;
  state.playing = true;
  state.lastTick = performance.now();
  $("play-icon").textContent = "❚❚";
  requestAnimationFrame(playbackTick);
}

function playbackTick(now) {
  if (!state.playing) return;
  const dt = Math.min(0.1, (now - state.lastTick) / 1000);
  state.lastTick = now;
  state.step += dt * 1.35 * state.speed;
  const maxS = state.puzzle.turns + 1;
  if (state.step >= maxS) { state.step = maxS; stopPlayback(); }
  $("step-slider").value = String(state.step);
  state.viewer.setSolveStep(state.step);
  state.map.setStep(state.step);
  updateStepReadout();
  if (state.playing) requestAnimationFrame(playbackTick);
}

function renderNerdLiveStats() {
  const el = $("nerd-live-stats");
  if (!el || !state.puzzle || !state.geom) return;
  const pz = state.puzzle, g = state.geom, a = g.audit;
  const rows = [
    ["Board / Nodes", `${pz.board} (${pz.N}×${pz.N})`],
    ["Reachable States", `${pz.reachable} / ${pz.totalStates}`],
    ["Move Mix", `${pz.nPivotB}B / ${pz.nPivotS}S / ${pz.nSlide}SL`],
    ["Dead Ends / Max Deg", `${pz.deadEnds} / deg≤${pz.maxDeg}`],
    ["Exit-S Narrow Only", pz.exitSIsNarrow ? "YES ✓" : "NO"],
    ["Z-Lock / Backwards", `${a.startLiftBlock.toFixed(1)} / ${a.backwardsExitBlock.toFixed(1)} mm³`],
    ["Base / Cap Ø", `${(g.rBase * 2).toFixed(0)} / ${(g.rCap * 2).toFixed(0)} mm`],
    ["Total Mesh Tris", ((g.printA.indices.length + g.printB.indices.length) / 3).toLocaleString()],
  ];
  el.innerHTML = rows.map(([k, v]) => `<div class="nerd-stat"><span>${k}</span><strong>${v}</strong></div>`).join("");
}

function initTooltips() {
  const tipEl = $("studio-tip");
  if (!tipEl) return;
  let timer = 0, activeTarget = null;
  const hide = () => { clearTimeout(timer); activeTarget = null; tipEl.classList.remove("show"); tipEl.setAttribute("aria-hidden", "true"); };
  const show = (el) => {
    const body = el.getAttribute("data-tip");
    if (!body) return;
    const title = el.getAttribute("data-tip-title") || "";
    tipEl.innerHTML = (title ? `<div class="studio-tip-title">${title}</div>` : "") + `<div class="studio-tip-body">${body}</div>`;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight, pad = 10, gap = 9;
    tipEl.style.left = "0px"; tipEl.style.top = "0px";
    const tr = tipEl.getBoundingClientRect();
    const tw = tr.width || 240, th = tr.height || 60;
    let left, top;
    if (el.closest("#drawer") && r.left > tw + gap + pad) {
      left = r.left - tw - gap;
      top = r.top + (r.height - th) * 0.5;
    } else {
      left = r.left + (r.width - tw) * 0.5;
      top = r.top - th - gap;
      if (top < pad) top = r.bottom + gap;
    }
    tipEl.style.left = `${Math.round(Math.max(pad, Math.min(vw - tw - pad, left)))}px`;
    tipEl.style.top = `${Math.round(Math.max(pad, Math.min(vh - th - pad, top)))}px`;
    tipEl.setAttribute("aria-hidden", "false");
    tipEl.classList.add("show");
  };
  document.addEventListener("pointerover", (e) => {
    const el = e.target.closest?.("[data-tip]");
    if (!el) { hide(); return; }
    if (el === activeTarget) return;
    clearTimeout(timer); activeTarget = el;
    timer = setTimeout(() => { if (activeTarget === el) show(el); }, 130);
  });
  document.addEventListener("pointerout", (e) => {
    if (!activeTarget || e.relatedTarget?.closest?.("[data-tip]") === activeTarget) return;
    hide();
  });
  document.addEventListener("pointerdown", hide, true);
  window.addEventListener("keydown", (e) => { if (e.key === "Escape") hide(); });
  document.querySelector(".drawer-body")?.addEventListener("scroll", hide, { passive: true });
}

function wireUI() {
  const pGrid = $("preset-grid");
  for (const pr of PRESETS) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "preset-chip";
    btn.dataset.preset = pr.id;
    btn.dataset.tipTitle = pr.label;
    btn.dataset.tip = pr.tip;
    btn.innerHTML = `<div class="preset-title">${pr.label}</div><div class="preset-desc">${pr.desc}</div>`;
    btn.addEventListener("click", () => {
      cancelSearch(); stopPlayback();
      state.params = clampParams({ ...state.params, ...pr.params });
      state.lastSearchInfo = "";
      state.step = 0;
      rebuild({ refit: true });
      toast(`Loaded ${pr.label}`);
    });
    pGrid.appendChild(btn);
  }

  document.querySelectorAll("#view-pills .pill").forEach((b) => {
    b.addEventListener("click", () => { if (b.dataset.view !== "sealed") stopPlayback(); setView(b.dataset.view); });
  });
  $("btn-xray").addEventListener("click", (e) => state.viewer.setXray(e.currentTarget.classList.toggle("active")));
  $("btn-edges").addEventListener("click", (e) => state.viewer.setEdges(e.currentTarget.classList.toggle("active")));
  $("btn-fit").addEventListener("click", () => state.viewer.fitView(true));

  const openHelp = (tab = "quick") => {
    renderNerdLiveStats();
    document.querySelectorAll(".modal-tabs button").forEach((b) => b.classList.toggle("active", b.dataset.htab === tab));
    document.querySelectorAll(".modal-pane").forEach((p) => p.classList.toggle("active", p.id === `hpane-${tab}`));
    $("help-modal").hidden = false;
    $("btn-help").classList.add("active");
  };
  const closeHelp = () => { $("help-modal").hidden = true; $("btn-help").classList.remove("active"); };
  $("btn-help").addEventListener("click", () => ($("help-modal").hidden ? openHelp("quick") : closeHelp()));
  $("btn-help-close").addEventListener("click", closeHelp);
  $("help-modal").addEventListener("click", (e) => { if (e.target === $("help-modal")) closeHelp(); });
  document.querySelectorAll(".modal-tabs button").forEach((b) => {
    b.addEventListener("click", () => {
      const t = b.dataset.htab;
      document.querySelectorAll(".modal-tabs button").forEach((x) => x.classList.toggle("active", x === b));
      document.querySelectorAll(".modal-pane").forEach((p) => p.classList.toggle("active", p.id === `hpane-${t}`));
      if (t === "nerd") renderNerdLiveStats();
    });
  });

  document.querySelectorAll(".tab").forEach((t) => {
    t.addEventListener("click", () => {
      const name = t.dataset.tab;
      document.querySelectorAll(".tab").forEach((x) => x.classList.toggle("active", x === t));
      document.querySelectorAll(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === `panel-${name}`));
      if (name === "map") state.map.draw();
    });
  });

  $("inp-seed").addEventListener("change", (e) => {
    cancelSearch(); state.lastSearchInfo = "";
    state.params.seed = Math.abs(Math.round(Number(e.target.value) || 0));
    rebuild({ forceEvolve: true });
  });
  $("inp-minLevel").addEventListener("input", (e) => {
    const val = Number(e.target.value);
    state.params.minLevel = val <= 3 ? 0 : val;
    updateMinLevelUI();
    try { history.replaceState(null, "", paramsToHash(state.params)); } catch (_) {}
  });
  $("btn-evolve").addEventListener("click", async () => {
    if (state.searching) { state.searchCancel = true; $("btn-evolve-label").textContent = "■ Stopping…"; return; }
    stopPlayback();
    const target = state.params.minLevel;
    if (target < 4) {
      state.params.seed = Math.floor(Math.random() * 999999) + 1;
      state.lastSearchInfo = ""; state.step = 0;
      rebuild({ forceEvolve: true });
      toast(`Evolved LVL ${state.puzzle.turns} maze (seed ${state.params.seed})`);
      return;
    }
    const range = estimateLevelRange(state.params);
    const maxAttempts = target > range.reliableMax ? 500 : 200;
    const token = ++state.searchToken;
    state.searching = true; state.searchCancel = false;
    updateMinLevelUI();
    const metaEl = $("build-meta");
    metaEl.classList.add("searching");
    $("btn-evolve-label").textContent = "■ Stop";

    const res = await searchPuzzleForMinLevel(state.params, {
      minLevel: target,
      maxAttempts,
      shouldStop: () => state.searchCancel || token !== state.searchToken,
      yieldFn: (attempt) => (attempt % 4 === 0 ? new Promise((r) => setTimeout(r, 0)) : null),
      onProgress: ({ attempt, bestTurns }) => {
        if (token !== state.searchToken) return;
        metaEl.textContent = `Searching LVL ≥ ${target}… try #${attempt}/${maxAttempts} · best: LVL ${bestTurns}`;
        $("btn-evolve-label").textContent = state.searchCancel ? "■ Stopping…" : `■ Stop (#${attempt})`;
      },
    });
    if (token !== state.searchToken) return;
    state.searching = false; state.searchCancel = false;
    metaEl.classList.remove("searching");
    updateMinLevelUI();
    if (res && res.puzzle) {
      state.params.seed = res.seed; state.step = 0;
      state.lastSearchInfo = res.metTarget ? ` (${res.attempts} ${res.attempts === 1 ? "try" : "tries"})` : "";
      rebuild({ customPuzzle: res.puzzle, refit: false });
      toast(res.metTarget
        ? `Found LVL ${res.puzzle.turns} in ${res.attempts} ${res.attempts === 1 ? "try" : "tries"} (seed ${res.seed})`
        : `Stopped/capped — best found: LVL ${res.puzzle.turns} (seed ${res.seed})`, 3600);
    }
  });

  document.querySelectorAll("#board-pills button").forEach((b) => {
    b.addEventListener("click", () => {
      cancelSearch(); state.lastSearchInfo = "";
      state.params.board = b.dataset.board;
      updateMinLevelUI();
      rebuild({ forceEvolve: true, refit: true });
    });
  });
  document.querySelectorAll("#cap-style-pills button").forEach((b) => {
    b.addEventListener("click", () => {
      state.params.capStyle = b.dataset.cap;
      rebuild({ refit: true });
    });
  });

  const bindSlider = (id, key, fmt) => {
    $(id).addEventListener("input", (e) => {
      const val = Number(e.target.value);
      state.params[key] = val;
      $(`val-${key}`).textContent = fmt(val);
      scheduleRebuild(150);
    });
  };
  bindSlider("inp-pitch", "pitch", (v) => `${v.toFixed(1)} mm`);
  bindSlider("inp-clearance", "clearance", (v) => `${v.toFixed(2)} mm`);
  bindSlider("inp-capRim", "capRim", (v) => `${v.toFixed(1)} mm`);

  $("btn-play").addEventListener("click", togglePlayback);
  document.querySelectorAll("#speed-pills .spd").forEach((b) => {
    b.addEventListener("click", () => {
      state.speed = Number(b.dataset.speed);
      document.querySelectorAll("#speed-pills .spd").forEach((x) => x.classList.toggle("active", x === b));
    });
  });
  $("step-slider").addEventListener("input", (e) => {
    stopPlayback();
    state.step = Number(e.target.value);
    if (state.viewer.viewMode !== "sealed") setView("sealed");
    state.viewer.setSolveStep(state.step);
    state.map.setStep(state.step);
    updateStepReadout();
  });

  $("btn-spoiler").addEventListener("click", () => {
    state.spoilerOpen = !state.spoilerOpen;
    $("spoiler-box").classList.toggle("hidden", !state.spoilerOpen);
    $("spoiler-veil").classList.toggle("hidden", state.spoilerOpen);
    $("btn-spoiler").textContent = state.spoilerOpen ? "Hide Spoiler" : "Reveal Spoiler";
  });

  const baseName = () => `${state.params.name}_${state.params.board}_s${state.params.seed}`;
  $("btn-exp-a").addEventListener("click", () => {
    triggerDownload(buildBinarySTL(state.geom.printA.verts, state.geom.printA.indices, "Pivot-Walker Base A"), `${baseName()}_base_a.stl`);
    toast("Downloaded Base A STL");
  });
  $("btn-exp-b").addEventListener("click", () => {
    triggerDownload(buildBinarySTL(state.geom.printB.verts, state.geom.printB.indices, "Pivot-Walker Cap B"), `${baseName()}_cap_b.stl`);
    toast("Downloaded Cap B STL");
  });
  $("btn-exp-plate").addEventListener("click", () => {
    const m = mergeMeshes([
      translateMesh(state.geom.printA, state.geom.plateOffsetA),
      translateMesh(state.geom.printB, state.geom.plateOffsetB),
    ]);
    triggerDownload(buildBinarySTL(m.verts, m.indices, "Pivot-Walker Plate"), `${baseName()}_plate.stl`);
    toast("Downloaded Plate STL");
  });
  $("btn-exp-3mf").addEventListener("click", () => {
    const bx = state.params.bedX * 0.5, by = state.params.bedY * 0.5;
    const buf = build3MF([
      { name: "Base A (Graphite)", verts: state.geom.printA.verts, indices: state.geom.printA.indices, colorHex: "#3A5463", offset: [bx + state.geom.plateOffsetA[0], by, 0] },
      { name: "Cap B (Brass)", verts: state.geom.printB.verts, indices: state.geom.printB.indices, colorHex: "#E0A952", offset: [bx + state.geom.plateOffsetB[0], by, 0] },
    ], `Pivot-Walker (${baseName()})`);
    triggerDownload(buf, `${baseName()}.3mf`, "model/3mf");
    toast("Downloaded 2-color 3MF Plate");
  });
  $("btn-exp-card").addEventListener("click", () => {
    const canvas = renderSolutionCardCanvas(state.params, state.puzzle, state.geom.audit, (ctx, x, y, w, h) => {
      drawTrackMapOnContext(ctx, x, y, w, h, state.puzzle, state.geom, 0, false);
    });
    canvas.toBlob((blob) => { if (blob) triggerDownload(blob, `${baseName()}_solution_card.png`, "image/png"); toast("Downloaded Solution Card"); }, "image/png");
  });
  $("btn-share").addEventListener("click", async () => {
    const url = window.location.origin + window.location.pathname + paramsToHash(state.params);
    try { await navigator.clipboard.writeText(url); toast("Share link copied!"); }
    catch (_) { window.prompt("Copy share link:", url); }
  });
  $("btn-save").addEventListener("click", () => {
    triggerDownload(serializeDesign(state.params, state.puzzle), `${baseName()}.pwalker`, "application/json");
    toast("Saved .pwalker JSON");
  });
  $("btn-load").addEventListener("click", () => $("file-load").click());
  $("file-load").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      cancelSearch(); state.lastSearchInfo = "";
      const { params, rawPuzzle } = parseDesign(await file.text());
      state.params = params;
      state.step = 0;
      rebuild({ refit: true, customPuzzle: rawPuzzle ? rebuildFromRawPuzzle(rawPuzzle) : null });
      toast(`Loaded ${file.name}`);
    } catch (err) { toast(`Load error: ${err.message}`, 4000); }
    e.target.value = "";
  });

  window.addEventListener("keydown", (e) => {
    if (e.target.tagName === "INPUT") return;
    if (e.code === "Space") { e.preventDefault(); togglePlayback(); }
    else if (e.key === "f" || e.key === "F") state.viewer.fitView(true);
    else if (e.key === "?" || (e.key === "/" && e.shiftKey)) { e.preventDefault(); $("btn-help").click(); }
    else if (e.key === "Escape" && !$("help-modal").hidden) closeHelp();
  });

  initTooltips();
}

async function boot() {
  try {
    const bv = $("brand-ver"); if (bv) bv.textContent = `v${APP_VERSION}`;
    const mv = $("modal-ver"); if (mv) mv.textContent = `v${APP_VERSION}`;
    const fromHash = paramsFromHash(window.location.hash);
    if (fromHash) state.params = fromHash;
    clampMinLevelToSettings();

    state.viewer = new StudioViewer($("viewport"));
    state.map = new TrackMapView($("track-canvas"));
    wireUI();

    $("loader-status").textContent = "Starting 3D engine…";
    const wasm = await Module({ locateFile: (file) => `./vendor/${file}` });
    wasm.setup();
    state.wasm = wasm;

    $("loader-status").textContent = "Evolving compass maze…";
    await new Promise((r) => setTimeout(r, 20));
    rebuild({ refit: true });
    $("loader").classList.add("done");

    window.__pivotWalker = {
      getState: () => ({ params: state.params, turns: state.puzzle?.turns, audit: state.geom?.audit, viewMode: state.viewer?.viewMode }),
      setView,
      setStep: (s) => {
        state.step = s;
        $("step-slider").value = String(s);
        state.viewer.setSolveStep(s);
        state.map.setStep(s);
        updateStepReadout();
      },
    };
  } catch (err) {
    console.error("Boot failed:", err);
    $("loader-status").textContent = `Error: ${err.message}`;
  }
}

boot();
