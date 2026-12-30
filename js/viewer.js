/**
 * Pivot-Walker Studio — Three.js PBR WebGL Viewport (Precision Brass & Graphite-Teal).
 */

import * as THREE from "three";
import { OrbitControls } from "../vendor/OrbitControls.js";

const COLOR_A = 0x3A5463; // Graphite-Teal Base
const COLOR_B = 0xE0A952; // Machined Brass Cap
const EDGE_A = 0x101820;
const EDGE_B = 0x4E330B;

function buildCreasedGeometry(verts, indices, creaseDeg = 28) {
  const nTris = (indices.length / 3) | 0;
  const fN = new Float32Array(nTris * 3);
  const vertTris = new Map();

  for (let t = 0; t < nTris; t++) {
    const a = indices[t * 3], b = indices[t * 3 + 1], c = indices[t * 3 + 2];
    const a3 = a * 3, b3 = b * 3, c3 = c * 3;
    const ax = verts[b3] - verts[a3], ay = verts[b3 + 1] - verts[a3 + 1], az = verts[b3 + 2] - verts[a3 + 2];
    const bx = verts[c3] - verts[a3], by = verts[c3 + 1] - verts[a3 + 1], bz = verts[c3 + 2] - verts[a3 + 2];
    let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
    const len = Math.hypot(nx, ny, nz) || 1;
    fN[t * 3] = nx / len; fN[t * 3 + 1] = ny / len; fN[t * 3 + 2] = nz / len;
    for (const vi of [a, b, c]) {
      let arr = vertTris.get(vi);
      if (!arr) { arr = []; vertTris.set(vi, arr); }
      arr.push(t);
    }
  }

  const cosThr = Math.cos((creaseDeg * Math.PI) / 180);
  const pos = new Float32Array(nTris * 9);
  const norm = new Float32Array(nTris * 9);

  for (let t = 0; t < nTris; t++) {
    const fnx = fN[t * 3], fny = fN[t * 3 + 1], fnz = fN[t * 3 + 2];
    for (let k = 0; k < 3; k++) {
      const vi = indices[t * 3 + k];
      const v3 = vi * 3;
      const o = t * 9 + k * 3;
      pos[o] = verts[v3]; pos[o + 1] = verts[v3 + 1]; pos[o + 2] = verts[v3 + 2];
      let sx = 0, sy = 0, sz = 0;
      const adj = vertTris.get(vi);
      for (let i = 0; i < adj.length; i++) {
        const t2 = adj[i] * 3;
        if (fnx * fN[t2] + fny * fN[t2 + 1] + fnz * fN[t2 + 2] >= cosThr) {
          sx += fN[t2]; sy += fN[t2 + 1]; sz += fN[t2 + 2];
        }
      }
      const sl = Math.hypot(sx, sy, sz) || 1;
      norm[o] = sx / sl; norm[o + 1] = sy / sl; norm[o + 2] = sz / sl;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(norm, 3));
  return geo;
}

export class StudioViewer {
  constructor(container) {
    this.container = container;
    this.scene = new THREE.Scene();

    this.camera = new THREE.PerspectiveCamera(34, 1, 0.5, 2500);
    this.camera.up.set(0, 0, 1);
    this.camera.position.set(60, -195, 165);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.target.set(0, 0, 8);

    const hemi = new THREE.HemisphereLight(0xDCEBFF, 0x263241, 1.05);
    hemi.position.set(0, 0, 220);
    this.scene.add(hemi);

    const key = new THREE.DirectionalLight(0xFFF3DF, 1.95);
    key.position.set(120, -110, 200);
    this.scene.add(key);

    const fill = new THREE.DirectionalLight(0x9FD2FF, 1.0);
    fill.position.set(-150, 90, 100);
    this.scene.add(fill);

    const rim = new THREE.DirectionalLight(0xF5D29A, 0.65);
    rim.position.set(-20, 160, -60);
    this.scene.add(rim);

    this.bedGroup = new THREE.Group();
    this.scene.add(this.bedGroup);
    this._buildBedGrid(256, 256);

    this.modelGroup = new THREE.Group();
    this.scene.add(this.modelGroup);

    this.meshes = {};
    this.geomData = null;
    this.viewMode = "sealed";
    this.xray = false;
    this.showEdges = true;
    this.solveStep = 0;

    this._onResize = () => this.resize();
    window.addEventListener("resize", this._onResize);
    this.resize();

    const loop = () => {
      this._rafId = requestAnimationFrame(loop);
      this.controls.update();
      this.renderer.render(this.scene, this.camera);
    };
    loop();
  }

  _buildBedGrid(bx, by) {
    const pts = [];
    const hx = bx * 0.5, hy = by * 0.5;
    for (let x = -hx; x <= hx + 0.01; x += 16) pts.push(x, -hy, -0.05, x, hy, -0.05);
    for (let y = -hy; y <= hy + 0.01; y += 16) pts.push(-hx, y, -0.05, hx, y, -0.05);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3));
    this.bedGroup.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x263342, transparent: true, opacity: 0.6 })));
  }

  _makePart(meshData, colorHex, edgeHex, metalness = 0.25) {
    const geo = buildCreasedGeometry(meshData.verts, meshData.indices, 28);
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.38,
      metalness,
      side: THREE.FrontSide,
    });
    const mesh = new THREE.Mesh(geo, mat);

    const idxGeo = new THREE.BufferGeometry();
    idxGeo.setAttribute("position", new THREE.BufferAttribute(meshData.verts, 3));
    idxGeo.setIndex(new THREE.BufferAttribute(meshData.indices, 1));
    const edgesGeo = new THREE.EdgesGeometry(idxGeo, 24);
    idxGeo.dispose();

    const edgesMat = new THREE.LineBasicMaterial({ color: edgeHex, transparent: true, opacity: 0.55 });
    const edges = new THREE.LineSegments(edgesGeo, edgesMat);
    edges.visible = this.showEdges;

    const grp = new THREE.Group();
    grp.add(mesh);
    grp.add(edges);
    grp.userData = { mesh, edges, mat, edgesMat };
    return grp;
  }

  _makeOverlay(gd) {
    const grp = new THREE.Group();
    for (const seg of gd.ribbonPts) {
      const col = seg.type === "pivotB" ? 0xF472B6 : seg.type === "pivotS" ? 0x2DD4BF : 0xE0A952;
      const curve = new THREE.CatmullRomCurve3(seg.pts.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
      grp.add(new THREE.Mesh(
        new THREE.TubeGeometry(curve, 14, 0.36, 8, false),
        new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.72 })
      ));
    }
    const ring = (xy, r, col) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, 0.42, 8, 24), new THREE.MeshBasicMaterial({ color: col }));
      m.position.set(xy[0], xy[1], gd.zBaseTop + 0.55);
      grp.add(m);
    };
    ring(gd.markers.startB, 3.2, 0x3DD68C);
    ring(gd.markers.startS, 2.2, 0x3DD68C);
    ring(gd.markers.exitB, 3.4, 0xE0A952);
    ring(gd.markers.exitS, 2.4, 0x2DD4BF);
    return grp;
  }

  _makeSolidPins(gd) {
    const grp = new THREE.Group();
    const big = this._makePart(gd.bigPinLocal, 0xF5BE58, 0x7A4E0A, 0.32);
    const small = this._makePart(gd.smallPinLocal, 0x38E8D0, 0x0B5C52, 0.28);
    const barGeo = new THREE.BoxGeometry(gd.pitch, 1.35, 0.9);
    const barMat = new THREE.MeshStandardMaterial({ color: 0xE8EEF5, metalness: 0.35, roughness: 0.35 });
    const bar = new THREE.Mesh(barGeo, barMat);
    bar.position.set(0, 0, (gd.zCapBot ?? gd.zBaseTop + 0.35) + 0.45);
    grp.add(bar);
    grp.add(big);
    grp.add(small);
    grp.userData.parts = [big, small];
    return grp;
  }

  _disposeGroup(grp) {
    grp.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) o.material.dispose();
    });
  }

  setGeometry(geomData) {
    this.geomData = geomData;
    while (this.modelGroup.children.length) {
      const c = this.modelGroup.children.pop();
      this._disposeGroup(c);
    }
    this.meshes = {
      baseA: this._makePart(geomData.printA, COLOR_A, EDGE_A, 0.22),
      capPrintB: this._makePart(geomData.printB, COLOR_B, EDGE_B, 0.36),
      capAsmB: this._makePart(geomData.capLocal, COLOR_B, EDGE_B, 0.36),
      capDiscAsm: this._makePart(geomData.capDiscLocal, COLOR_B, EDGE_B, 0.36),
      pinsAsm: this._makeSolidPins(geomData),
      overlay: this._makeOverlay(geomData),
    };
    for (const grp of Object.values(this.meshes)) this.modelGroup.add(grp);
    this.applyState();
  }

  setViewMode(mode, refit = true) {
    this.viewMode = mode;
    this.applyState();
    if (refit) this.fitView(true);
  }

  setXray(on) { this.xray = !!on; this.applyState(); }
  setEdges(on) { this.showEdges = !!on; this.applyState(); }
  setSolveStep(s) { this.solveStep = s; this.applyState(); }

  applyState() {
    if (!this.geomData) return;
    const { baseA, capPrintB, capAsmB, capDiscAsm, pinsAsm, overlay } = this.meshes;
    const gd = this.geomData;
    for (const g of [baseA, capPrintB, capAsmB, capDiscAsm, pinsAsm, overlay]) {
      g.visible = false;
      g.position.set(0, 0, 0);
      g.rotation.set(0, 0, 0);
      if (g.userData.edges) g.userData.edges.visible = this.showEdges;
      if (g.userData.parts) {
        for (const p of g.userData.parts) if (p.userData.edges) p.userData.edges.visible = this.showEdges;
      }
    }

    const setOp = (g, op) => {
      g.userData.mat.transparent = op < 1;
      g.userData.mat.opacity = op;
      g.userData.mat.depthWrite = op >= 1;
      g.userData.edgesMat.opacity = op < 1 ? 0.18 : 0.55;
      g.userData.mat.needsUpdate = true;
    };

    const m = this.viewMode;
    if (m === "sealed") {
      baseA.visible = true;
      setOp(baseA, 1.0);
      const pose = gd.getCapPoseAtStep(this.solveStep);
      capAsmB.position.set(pose.mx, pose.my, pose.liftZ);
      capAsmB.rotation.set(0, 0, pose.angRad);
      capDiscAsm.position.set(pose.mx, pose.my, pose.liftZ);
      capDiscAsm.rotation.set(0, 0, pose.angRad);
      pinsAsm.position.set(pose.mx, pose.my, pose.liftZ);
      pinsAsm.rotation.set(0, 0, pose.angRad);
      if (this.xray) {
        capDiscAsm.visible = true;
        setOp(capDiscAsm, 0.14);
        pinsAsm.visible = true;
        overlay.visible = true;
      } else {
        capAsmB.visible = true;
        setOp(capAsmB, 1.0);
      }
    } else if (m === "exploded") {
      baseA.visible = true;
      setOp(baseA, 1.0);
      const pose = gd.getCapPoseAtStep(0);
      capAsmB.position.set(pose.mx, pose.my, 34.0);
      capAsmB.rotation.set(0, 0, pose.angRad);
      capDiscAsm.position.set(pose.mx, pose.my, 34.0);
      capDiscAsm.rotation.set(0, 0, pose.angRad);
      pinsAsm.position.set(pose.mx, pose.my, 34.0);
      pinsAsm.rotation.set(0, 0, pose.angRad);
      if (this.xray) {
        capDiscAsm.visible = true;
        setOp(capDiscAsm, 0.22);
        pinsAsm.visible = true;
      } else {
        capAsmB.visible = true;
        setOp(capAsmB, 1.0);
      }
      overlay.visible = true;
    } else if (m === "plate") {
      baseA.visible = true;
      capPrintB.visible = true;
      setOp(baseA, 1.0);
      setOp(capPrintB, 1.0);
      baseA.position.set(...gd.plateOffsetA);
      capPrintB.position.set(...gd.plateOffsetB);
    } else if (m === "piece_a") {
      baseA.visible = true;
      setOp(baseA, 1.0);
      overlay.visible = this.xray;
    } else if (m === "piece_b") {
      capPrintB.visible = true;
      setOp(capPrintB, 1.0);
    }
  }

  fitView(resetAngles = false) {
    const box = new THREE.Box3();
    for (const [k, g] of Object.entries(this.meshes)) {
      if (k !== "overlay" && g.visible) box.expandByObject(g);
    }
    if (box.isEmpty()) return;
    const ctr = new THREE.Vector3();
    const size = new THREE.Vector3();
    box.getCenter(ctr);
    box.getSize(size);
    const radius = Math.max(size.length() * 0.5, 25);
    const dist = (radius / Math.sin(THREE.MathUtils.degToRad(this.camera.fov * 0.5))) * 1.16;

    this.controls.target.copy(ctr);
    if (resetAngles) {
      let dir;
      if (this.viewMode === "plate") dir = new THREE.Vector3(0.06, -0.92, 0.96).normalize();
      else if (this.viewMode === "piece_a") dir = new THREE.Vector3(0.08, -0.58, 1.25).normalize();
      else if (this.viewMode === "piece_b") dir = new THREE.Vector3(0.28, -0.95, 0.85).normalize();
      else if (this.viewMode === "exploded") dir = new THREE.Vector3(0.55, -0.95, 0.72).normalize();
      else dir = new THREE.Vector3(0.26, -0.82, 0.94).normalize();
      this.camera.position.copy(ctr).addScaledVector(dir, dist);
    } else {
      const dir = this.camera.position.clone().sub(ctr).normalize();
      this.camera.position.copy(ctr).addScaledVector(dir, dist);
    }
    this.controls.update();
  }

  resize() {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }
}
