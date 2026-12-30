/**
 * Pivot-Walker Studio — Zero-Dependency Exporters:
 *   - Binary STL (exact 84 + 50 * nTris bytes)
 *   - Multi-Object 3MF Plate (STORE ZIP + CRC32, Bambu/Orca/Prusa extruder config)
 *   - Printable Quarter-Fold "No-Peeking" Solution Card PNG (A4)
 *   - Exact watertight 2-manifold edgeCheck() helper for tests
 */

export function translateMesh(mesh, offset) {
  const out = new Float32Array(mesh.verts.length);
  const ox = offset[0], oy = offset[1], oz = offset[2];
  for (let i = 0; i < mesh.verts.length; i += 3) {
    out[i] = mesh.verts[i] + ox;
    out[i + 1] = mesh.verts[i + 1] + oy;
    out[i + 2] = mesh.verts[i + 2] + oz;
  }
  return { verts: out, indices: mesh.indices };
}

export function mergeMeshes(items) {
  let vLen = 0, iLen = 0;
  for (const m of items) { vLen += m.verts.length; iLen += m.indices.length; }
  const verts = new Float32Array(vLen);
  const indices = new Uint32Array(iLen);
  let vOff = 0, iOff = 0, vBase = 0;
  for (const m of items) {
    verts.set(m.verts, vOff);
    for (let k = 0; k < m.indices.length; k++) indices[iOff + k] = m.indices[k] + vBase;
    vOff += m.verts.length;
    iOff += m.indices.length;
    vBase += (m.verts.length / 3) | 0;
  }
  return { verts, indices };
}

export function buildBinarySTL(verts, indices, headerText = "Pivot-Walker Studio") {
  const nTris = (indices.length / 3) | 0;
  const buf = new ArrayBuffer(84 + nTris * 50);
  const view = new DataView(buf);
  const enc = new TextEncoder().encode(headerText.slice(0, 80));
  new Uint8Array(buf, 0, Math.min(80, enc.length)).set(enc.subarray(0, 80));
  view.setUint32(80, nTris, true);

  let pos = 84;
  for (let i = 0; i < indices.length; i += 3) {
    const i0 = indices[i] * 3, i1 = indices[i + 1] * 3, i2 = indices[i + 2] * 3;
    const x0 = verts[i0], y0 = verts[i0 + 1], z0 = verts[i0 + 2];
    const x1 = verts[i1], y1 = verts[i1 + 1], z1 = verts[i1 + 2];
    const x2 = verts[i2], y2 = verts[i2 + 1], z2 = verts[i2 + 2];
    const ax = x1 - x0, ay = y1 - y0, az = z1 - z0;
    const bx = x2 - x0, by = y2 - y0, bz = z2 - z0;
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    view.setFloat32(pos, nx / len, true);
    view.setFloat32(pos + 4, ny / len, true);
    view.setFloat32(pos + 8, nz / len, true);
    view.setFloat32(pos + 12, x0, true);
    view.setFloat32(pos + 16, y0, true);
    view.setFloat32(pos + 20, z0, true);
    view.setFloat32(pos + 24, x1, true);
    view.setFloat32(pos + 28, y1, true);
    view.setFloat32(pos + 32, z1, true);
    view.setFloat32(pos + 36, x2, true);
    view.setFloat32(pos + 40, y2, true);
    view.setFloat32(pos + 44, z2, true);
    view.setUint16(pos + 48, 0, true);
    pos += 50;
  }
  return buf;
}

export function edgeCheck(indices) {
  const directed = new Set();
  const nTris = (indices.length / 3) | 0;
  for (let i = 0; i < nTris; i++) {
    const a = indices[i * 3], b = indices[i * 3 + 1], c = indices[i * 3 + 2];
    for (const [u, v] of [[a, b], [b, c], [c, a]]) {
      const k = u * 1048576 + v;
      if (directed.has(k)) return { ok: false, reason: `duplicate edge ${u}->${v}` };
      directed.add(k);
    }
  }
  for (const k of directed) {
    const u = Math.floor(k / 1048576);
    const v = k - u * 1048576;
    if (!directed.has(v * 1048576 + u)) return { ok: false, reason: `boundary edge ${u}->${v}` };
  }
  return { ok: true, reason: "closed, oriented 2-manifold" };
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function buildStoreZip(files) {
  const enc = new TextEncoder();
  const entries = files.map((f) => {
    const nameBytes = enc.encode(f.name);
    const data = typeof f.data === "string" ? enc.encode(f.data) : f.data;
    return { nameBytes, data, crc: crc32(data) };
  });

  let localSize = 0, cdSize = 0;
  for (const e of entries) {
    localSize += 30 + e.nameBytes.length + e.data.length;
    cdSize += 46 + e.nameBytes.length;
  }
  const buf = new ArrayBuffer(localSize + cdSize + 22);
  const view = new DataView(buf);
  const out = new Uint8Array(buf);
  let off = 0;
  const offsets = [];

  for (const e of entries) {
    offsets.push(off);
    view.setUint32(off, 0x04034b50, true);
    view.setUint16(off + 4, 20, true);
    view.setUint32(off + 14, e.crc, true);
    view.setUint32(off + 18, e.data.length, true);
    view.setUint32(off + 22, e.data.length, true);
    view.setUint16(off + 26, e.nameBytes.length, true);
    out.set(e.nameBytes, off + 30);
    out.set(e.data, off + 30 + e.nameBytes.length);
    off += 30 + e.nameBytes.length + e.data.length;
  }

  const cdStart = off;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    view.setUint32(off, 0x02014b50, true);
    view.setUint16(off + 4, 20, true);
    view.setUint16(off + 6, 20, true);
    view.setUint32(off + 16, e.crc, true);
    view.setUint32(off + 20, e.data.length, true);
    view.setUint32(off + 24, e.data.length, true);
    view.setUint16(off + 28, e.nameBytes.length, true);
    view.setUint32(off + 42, offsets[i], true);
    out.set(e.nameBytes, off + 46);
    off += 46 + e.nameBytes.length;
  }

  view.setUint32(off, 0x06054b50, true);
  view.setUint16(off + 8, entries.length, true);
  view.setUint16(off + 10, entries.length, true);
  view.setUint32(off + 12, off - cdStart, true);
  view.setUint32(off + 16, cdStart, true);
  return buf;
}

export function build3MF(objects, title = "Pivot-Walker Plate") {
  const matEntries = objects
    .map((o, i) => `      <base name="${o.name}" displaycolor="${o.colorHex}" />`)
    .join("\n");

  const objXml = objects.map((o, idx) => {
    const id = idx + 1;
    const vs = [];
    for (let i = 0; i < o.verts.length; i += 3) {
      vs.push(`          <vertex x="${o.verts[i].toFixed(3)}" y="${o.verts[i + 1].toFixed(3)}" z="${o.verts[i + 2].toFixed(3)}" />`);
    }
    const ts = [];
    for (let i = 0; i < o.indices.length; i += 3) {
      ts.push(`          <triangle v1="${o.indices[i]}" v2="${o.indices[i + 1]}" v3="${o.indices[i + 2]}" />`);
    }
    return `    <object id="${id}" type="model" name="${o.name}" pid="10" pindex="${idx}">
      <mesh>
        <vertices>
${vs.join("\n")}
        </vertices>
        <triangles>
${ts.join("\n")}
        </triangles>
      </mesh>
    </object>`;
  }).join("\n");

  const itemsXml = objects.map((o, idx) => {
    const [ox, oy, oz] = o.offset || [0, 0, 0];
    return `    <item objectid="${idx + 1}" transform="1 0 0 0 1 0 0 0 1 ${ox.toFixed(3)} ${oy.toFixed(3)} ${oz.toFixed(3)}" />`;
  }).join("\n");

  const modelXml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
  <metadata name="Title">${title}</metadata>
  <resources>
    <basematerials id="10">
${matEntries}
    </basematerials>
${objXml}
  </resources>
  <build>
${itemsXml}
  </build>
</model>`;

  const settingsXml = `<?xml version="1.0" encoding="UTF-8"?>
<config>
  <plate>
    <metadata key="plater_id" value="1" />
    <metadata key="plater_name" value="${title}" />
  </plate>
${objects.map((o, idx) => `  <object id="${idx + 1}">
    <metadata key="name" value="${o.name}" />
    <metadata key="extruder" value="${idx + 1}" />
  </object>`).join("\n")}
</config>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml" />
  <Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml" />
  <Default Extension="config" ContentType="text/xml" />
</Types>`;

  const rels = `<?xml version="1.0" encoding="UTF-8"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" />
</Relationships>`;

  return buildStoreZip([
    { name: "[Content_Types].xml", data: contentTypes },
    { name: "_rels/.rels", data: rels },
    { name: "3D/3dmodel.model", data: modelXml },
    { name: "Metadata/model_settings.config", data: settingsXml },
  ]);
}

export function renderSolutionCardCanvas(params, puzzle, audit, drawMapFn) {
  const W = 1654, H = 2339;
  const hw = W / 2, hh = H / 2;
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d");

  ctx.fillStyle = "#F8F6F1";
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = "#D4CBB8";
  ctx.lineWidth = 2;
  ctx.setLineDash([12, 10]);
  ctx.beginPath(); ctx.moveTo(hw, 0); ctx.lineTo(hw, H); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, hh); ctx.lineTo(W, hh); ctx.stroke();
  ctx.setLineDash([]);

  // ---- FRONT COVER (bottom right) ----
  const fx = hw + 72, fw = hw - 144, fy = hh + 72;
  ctx.fillStyle = "#B87C24";
  ctx.font = "700 22px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("TWO-PIECE MECHANICAL PUZZLE", fx + fw / 2, fy + 80);
  ctx.fillStyle = "#121821";
  ctx.font = "800 62px system-ui, sans-serif";
  ctx.fillText("PIVOT", fx + fw / 2, fy + 170);
  ctx.fillText("WALKER", fx + fw / 2, fy + 236);

  // Compass-pin emblem
  const cx = fx + fw / 2, cy = fy + 455;
  ctx.strokeStyle = "#3A5463";
  ctx.lineWidth = 10;
  ctx.beginPath(); ctx.arc(cx, cy, 130, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "#1F9D8E";
  ctx.lineWidth = 14;
  ctx.beginPath(); ctx.arc(cx + 42, cy + 42, 118, Math.PI, Math.PI * 1.5); ctx.stroke();
  ctx.fillStyle = "#E0A952";
  ctx.beginPath(); ctx.arc(cx - 76, cy + 42, 26, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#1F9D8E";
  ctx.beginPath(); ctx.arc(cx + 42, cy - 76, 19, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = "#334155";
  ctx.font = "500 28px system-ui, sans-serif";
  ctx.fillText(`Level ${puzzle.turns}  ·  ${puzzle.nPivotB}B / ${puzzle.nPivotS}S / ${puzzle.nSlide} Slides`, cx, fy + 675);
  ctx.fillText(`${puzzle.deadEnds} Dead Ends  ·  Seed ${params.seed}`, cx, fy + 718);

  // ---- BACK COVER (bottom left) ----
  const bx = 72, by = hh + 72;
  ctx.textAlign = "left";
  ctx.fillStyle = "#121821";
  ctx.font = "800 40px system-ui, sans-serif";
  ctx.fillText("How to Solve", bx + 16, by + 90);
  const rules = [
    "1. Slide the brass cap flat against the base —",
    "   never force or pry upward.",
    "",
    "2. Two hidden pins swing around each other",
    "   like a compass in 90° arcs, mixed with",
    "   straight slides.",
    "",
    "3. When both pins reach the twin keyhole exit",
    "   in the RIGHT orientation, the cap lifts",
    "   straight free!",
    "",
    "To lock/reset: drop in at the keyhole and walk",
    "until both brass pins fill the two underside",
    "sight holes.",
    "",
    `Specs: ${params.board} · ${params.pitch.toFixed(1)} mm pitch`,
    `Fit: ${params.clearance.toFixed(2)} mm · Max overhang ${audit.maxOverhangDeg.toFixed(1)}°`,
  ];
  ctx.fillStyle = "#334155";
  ctx.font = "500 24px system-ui, sans-serif";
  rules.forEach((line, idx) => ctx.fillText(line, bx + 16, by + 165 + idx * 42));

  // ---- INSIDE (upside-down top half for quarter fold!) ----
  ctx.save();
  ctx.translate(W, hh);
  ctx.rotate(Math.PI);

  // Inside Top-Left (now bottom right after rotate) = Map
  if (typeof drawMapFn === "function") {
    ctx.fillStyle = "#121821";
    ctx.font = "800 32px system-ui, sans-serif";
    ctx.fillText("Track Map & Path", 80, 90);
    drawMapFn(ctx, 80, 130, hw - 160, hw - 160);
  }

  // Inside Top-Right = Move list
  const mx = hw + 80;
  ctx.fillStyle = "#121821";
  ctx.font = "800 32px system-ui, sans-serif";
  ctx.fillText("Solution (Spoiler!)", mx, 90);

  ctx.font = "700 20px ui-monospace, Consolas, monospace";
  ctx.fillStyle = "#1F7A6E";
  ctx.fillText("OPEN / DISASSEMBLE:", mx, 150);
  ctx.fillStyle = "#1E293B";
  ctx.font = "600 18px ui-monospace, Consolas, monospace";
  puzzle.moves.slice(0, 32).forEach((mv, i) => {
    const col = i < 16 ? 0 : 1;
    const row = i % 16;
    ctx.fillText(`${String(i + 1).padStart(2, "0")}. ${mv}`, mx + col * 310, 192 + row * 32);
  });
  ctx.fillStyle = "#B87C24";
  ctx.font = "700 20px ui-monospace, Consolas, monospace";
  ctx.fillText(`${puzzle.moves.length + 1}. Lift straight out!`, mx, 740);
  ctx.restore();

  return canvas;
}

export function triggerDownload(data, filename, mime = "application/octet-stream") {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
