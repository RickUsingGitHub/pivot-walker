# Pivot-Walker Studio

**A zero-build, 100%-client-side web generator for 3D-printable 2-piece alternating-hinge blind maze puzzles — running straight off GitHub Pages.**

### [Launch Pivot-Walker Studio →](https://rickusinggithub.github.io/pivot-walker/)

No installs, no servers, no external CDNs, no sign-in. Everything runs locally in your browser via vendored **Manifold-3D WebAssembly** + **Three.js WebGL**.

---

## How It Works

Instead of straight cube slides or cylindrical channels, **The Pivot-Walker** works like a drafting compass trapped inside a hidden maze:

- **Base A (Track Base):** Flat disc carved with `44.5°` dovetail **straight slides** and **`90°` quarter-circle pivot arcs** in two widths (**Wide** and **Narrow**), ending at a **Twin Keyhole Exit**.
- **Cap B (Walker Cap):** Opaque cover carrying two compact flat-rimmed `44.5°` mushroom pins — a **Big Pin** (`Ø 4.6 mm` head, fits **Wide** tracks only) and a **Small Pin** (`Ø 3.1 mm` head, fits **both**).
- **Walking Motion:** Anchor one pin in a pocket and swing the other `90°` around it, alternating with straight slides — forcing blind **3-point turns** because Big Pin cannot enter Narrow tracks or exit backwards out of the Small Keyhole.
- **100% Blind Mode:** In **Full Blind Lid** mode, the cap diameter is automatically sized so zero tracks ever peek out from any reachable state.
- **Underside Lock Sight Holes:** Two small peepholes through the floor of **Base A** (`Ø 3.6 mm` under `startB`, `Ø 2.4 mm` under `startS`) let you flip the puzzle over and confirm both brass pins are sitting in the deepest **Start** position (**Fully Locked**) without revealing any tracks.

## Features

- **4 Board Layouts + Presets:** `Pocket 12` (`4×4 Oct`), `Classic 4×4`, `Compass 21` (`5×5 Oct`), and `Labyrinth 5×5` (`25` nodes, paths up to **LVL 30+**).
- **Min LVL Targeted Retry & Live Max LVL Readout:** Set an optional **Evolve Min LVL** target so **Evolve New** retries seeds (~`4 ms/seed`!) until it hits your desired length.
- **Live 3D Animation & X-Ray:** Watch the cap physically **swing in `90°` arcs**, slide straight, and lift out of the Twin Keyhole Exit with glowing path ribbons.
- **Real Automated Physics Audits:** Every build checks overhang (`≤ 44.5°`), floating islands (`0`), watertight solids (`1/1`), continuous path + exit-lift collision (`0.0000 mm³`), **Z-lock**, and **backwards-exit blocking**.
- **Self-Documenting Hover Tooltips + `?` Help & Nerd Info:** Plain-English UI with hover tooltips everywhere and deep math tucked inside `? → Nerd Info`.
- **Zero-Dependency Exports:** Multi-object 2-color **3MF Plate**, binary **STLs** (`Base A`, `Cap B`, `Plate`), printable quarter-fold **Solution Card**, shareable URL hash, and `.pwalker` JSON save/load.

## Recommended Print Settings

- **Supports:** **OFF** (guaranteed `≤ 45°` overhangs, `0` floating islands)
- **Layer height:** `0.16–0.20 mm` · **Walls:** `3–4` · **Infill:** `15–20%` **Gyroid**
- **Clearance:** Start at `0.30 mm` (default) on **Pocket 12**; break in the pins by sliding through a few tracks after printing.

## Running Tests Locally

```bash
node tests/test_engine.mjs
```

## License

MIT License — see [LICENSE](LICENSE). Vendored libraries: [Manifold-3D](vendor/LICENSE-manifold.txt) (Apache-2.0) and [Three.js](vendor/LICENSE-three.txt) (MIT).
