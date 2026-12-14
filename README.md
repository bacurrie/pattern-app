# pattern-app

Free, open-source sewing pattern software. Draft a block from body measurements, edit it,
and see the proportions on a 3D mannequin as you go. Working name; rename freely.

- **Pattern editing.** Pick a preset measurement set or type your own (mm, cm or inches).
  Adjust the design options (ease, lengths, advanced shaping). The flat pattern redraws live
  as SVG in millimetres, with piece titles, grainline / cut-on-fold marks and notches from FreeSewing.
  Drag to pan, use the wheel or pinch to zoom, or **Fit**.
- **Editing tools** (pattern toolbar, keys `V` / `A` / `S`):
  - **Move** (`V`): drag pieces around the sheet. This changes the layout only.
  - **Direct** (`A`): click a piece to show its anchor points and bezier handles. Drag an anchor, a handle
    or a whole segment. Shift-click adds to the selection, arrows nudge 1 mm (Shift: 10 mm), `[` / `]` cycle
    anchors, Escape deselects. **Reset piece** goes back to the draft. Undo/redo: Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z
    (or Ctrl+Y), or the buttons.
  - **Seams** (`S`): see which edges are sewn together and change it (below).
- **Seams.** Each seam joins two edges and has its own colour on both of them. Dashed connectors join
  start to start, end to end and middle to middle, and follow the pieces when you move them. A label shows
  both lengths and the difference; it turns to the warning colour above `--seam-warn-mm`.
  To link a seam, click one edge, Shift-click to extend it, then click the matching edge. The list
  under the measurements has **Flip** and **Unlink**, and **Show seams** hides the overlay.
  Brian starts with the shoulder, side, front and back sleeve cap and the underarm seams.
- **Body anchors.** In the Seams tool, pick an edge, or a single point with Alt-click or **Pick points**.
  Then choose a body line (CF, CB, Side, Shoulder, Neck base, Armscye, Chest, Underbust, Waist,
  High hip, Hip/seat) and press **Pin**. A pinned edge gets a solid bar, a pin and a label such as `→ CF`.
  The 3D warp places each piece by its anchors. This is how a one-piece bodice works: pin the front fold
  to CF and the side edge to CB, and unpin the back. See `examples/one-piece-wrap.pattern.json`.
  Brian's defaults are: front fold → CF, back fold → CB, sides → Side, shoulders → Shoulder, and the chest and
  waist lines → Chest / Waist.
- **3D preview.** A neutral parametric mannequin scaled to the measurements. The actual pattern pieces,
  with your edits, are warped onto it (see below). The panel's own lines are drawn on it: outline, neckline,
  armhole, notches, and the chest and waist lines. The neckline and armhole are also drawn as 3D lines. The sleeve cap is placed
  along the warped armhole, and the status line gives the cap ease. **Pose: Relaxed / T-pose**.
  **Body grid** shows labelled guide lines on the mannequin, with a legend. Drag to rotate, scroll to zoom,
  right-drag to pan, or use the buttons, including **Reset view**.
- **3D model mode.** Open a local .glb, .gltf (self-contained), .obj or .stl file in the same viewer,
  for objects that aren't garments.
- **Projects.** The measurements, options and design are a small JSON document. It autosaves
  in the browser (localStorage), and you can export or import it as a .json file.

> **The 3D view is a proportion preview, not a cloth simulation.** The mannequin is a lofted
> stack of ellipses. The flat pattern pieces are warped onto it as drafted, with no drape, physics,
> or seam stitching. It shows where lines, ease and lengths land on the body at the right scale.
> It doesn't show folds, fabric behaviour or the true fit.

### How the warp works

Each torso piece is gridded (8 mm cells; 6 mm for sleeves) over its bounding box. The panel outline is a
canvas texture with transparency, so the grid only shows inside the outline. Each grid point (u, v) is mapped as follows:
- **Height:** v goes to a height through the piece's horizontal anchors (Shoulder, Chest, Waist, …), piecewise linear between them.
- **Around the body:** u goes to an angle through its vertical anchors (CF = 0°, Side = 90°, CB = 180°).
  It's measured by arc length on the body ring at that height, pushed out by a small offset.
  When a piece is wider than the body there (positive ease), the ring is inflated so the arc lengths match.
- **Shoulders:** just under the shoulder seam, points blend over the top of the shoulder.
- **Fold pieces** are mirrored to the other side.

Sleeves use the seams: the cap edges (`cap-front` / `cap-back`) are spread by arc fraction along the
warped armhole, and the underarm seam lands at the underarm. Below the cap, the sleeve wraps the arm, out to the wrist.
It follows the arm in either pose.

## Run it

    npm install
    npm run dev        # http://localhost:5173
    npm run build      # type-check + production build into dist/
    npm run preview    # serve dist/ at http://localhost:4173

`dist/` is a static site with relative paths. You can open it from any web server or from GitHub Pages.

## Architecture

No UI framework. The UI is plain TypeScript, hand-written HTML (`index.html`) and one stylesheet.
Vite is the only build step.

| File | Job |
| --- | --- |
| `src/project.ts` | Project JSON format, validation, localStorage, file export/import |
| `src/designs.ts` | Registry of FreeSewing designs, plus `metrics()` that reads key garment dimensions off the drafted pieces |
| `src/draft.ts` | Project in, SVG and metrics out (no DOM). Also lists the design's options for the UI |
| `src/presets.ts` | Preset measurement sets from `@freesewing/models` |
| `src/measurements.ts` | Measurement labels; extra measurements the mannequin uses |
| `src/units.ts` | mm / cm / in display. Storage is always mm |
| `src/controls.ts` | Builds the measurement and option fields from the design's config |
| `src/pattern-view.ts` | Inline SVG with pan, zoom and keyboard control |
| `src/pieces.ts` | Pattern pieces as plain data (anchors, bezier segments, named points), edits (`applyEdits`), edge walking |
| `src/editor.ts` | Move and Direct tools, selection, handles, undo/redo |
| `src/seams.ts` | Seam and body-anchor types, body-line list, edge lengths |
| `src/seam-tool.ts` | Seams tool: edge picking, coloured edges, connectors, length labels, list |
| `src/anchor-tool.ts` | Pinning edges/points to body lines, pin drawing, anchor list |
| `src/three/body.ts` | Pure maths: mannequin rings, limbs, pose and body levels from measurements |
| `src/three/warp.ts` | Pure maths: warps pieces onto the body by anchors and seams, sleeve cap onto the armhole |
| `src/three/panel-texture.ts` | Draws a piece's outline and lines into a canvas texture |
| `src/three/body-grid.ts` | Labelled body guide lines |
| `src/three/viewer.ts` | three.js scene, OrbitControls, on-demand rendering, model mode |
| `src/three/model-loader.ts` | .glb / .gltf / .obj / .stl loading |
| `src/main.ts` | Wiring: project → draft → both views |

Data flow: **project → `draftProject()` → { svg, metrics, pieces } → `applyEdits()` → pattern view + tools,
and `buildBody(measurements, pose)` + `warpPieces(body, pieces, anchors, seams)` → 3D**.
For debugging, `window.patternApp` exposes `viewer`, `project()`, `warp()`, `anchorPos(piece, point)` and `update()`.
Because drafting returns plain data (an SVG string in mm plus numbers), the planned projection and print
modes can take the same result without touching the editor.

### Adding a design
Install a FreeSewing design, for example `npm i @freesewing/bella@4.10.2`. Add an entry to `DESIGNS` in
`src/designs.ts` with a `metrics()` function that reads its key points.

### Project file (v2)

Version 1 files still load; the new fields get their defaults.

    {
      "format": "pattern-app/project", "version": 2,
      "name": "Untitled block", "design": "brian",
      "preset": "cisMaleAdult40",          // null once measurements are edited
      "units": "cm",                        // display only; values are mm
      "measurements": { "chest": 1053, ... },
      "options": { "chestEase": 0.2 },      // only non-default values; pct options are fractions
      "sa": 10, "complete": true,
      "layout": { "brian.front": { "x": 12, "y": 0 } },    // piece moves on the sheet, mm
      "edits": { "brian.front": {                            // offsets on top of the draft, mm,
        "points": { "armhole": { "x": 0, "y": 15 } },        // keyed by FreeSewing point name
        "handles": { "armhole.out": { "x": -4, "y": 0 } } } },
      "seams": [ { "id": "side", "flip": false,              // null = the design's defaults
        "a": { "piece": "brian.front", "from": "hem", "to": "armhole" },
        "b": { "piece": "brian.back",  "from": "hem", "to": "armhole" } } ],
      "anchors": [ { "id": "front-cf", "piece": "brian.front",  // null = the design's defaults
        "from": "cfNeck", "to": "cfHem", "line": "CF" } ]     // no "to" = a single point
    }

Edits are re-applied after every measurement or option change. They are offsets, so heavy manual edits
can look odd after big measurement changes; **Reset piece** clears them.

## Accessibility

Every input has a real label, and the panels have headings. All controls work from the keyboard.
- **Pattern view:** when focused, the arrow keys pan, `+`/`-` zoom and `0` fits.
- **3D view:** when focused, the arrow keys pan, and the buttons rotate, zoom and reset.

Focus rings are visible. Text is white or light grey on slate, well above WCAG AA contrast. A status line under
the 3D view gives the key garment numbers (chest, ease, length, sleeve) as text.

## Knobs

All styling comes from CSS custom properties at the top of `src/style.css`:

- **Type:** `--font`, `--font-size`, `--line-height`
- **Colours:** `--bg`, `--panel`, `--ink`, `--muted`, `--rule`, `--accent`, `--border`
- **Grid:** `--space` (the one gap), `--page-margin`, `--panel-width`, `--view-min-height`. Panels stack below 900 px wide.
- **Pattern:** `--pattern-bg`, `--pattern-line`, `--pattern-sa`, `--pattern-note`, `--pattern-mark`, `--pattern-stroke`
- **Editing:** `--edit-color`, `--edit-handle`
- **Seams and anchors:** `--seam-width`, `--seam-warn-mm` (mismatch threshold), `--seam-warn-color`, `--anchor-color`
- **3D:** `--viewer-bg`, `--viewer-grid`, `--mannequin-color`, `--garment-color`, `--garment-line`, `--garment-accent`
  (neckline/armhole lines), `--garment-opacity`, `--body-grid` (read once at start-up), `--stage-min-height`

Mannequin proportions (depth ratios, arm angle and fallbacks for missing measurements) are named
constants in `src/three/body.ts`.

## Roadmap

1. **Projection mode.** A minimal full-screen pattern display for a projector, with calibration.
   The perspective maths will be adapted, with credit, from Pattern Projector's MIT-licensed
   `app/_lib/geometry.ts` (`getPerspectiveTransform`, `toMatrix3d`) and `pdfstitcher.ts`
   (https://github.com/Pattern-Projector/pattern-projector). Plain TypeScript, no React.
2. **Printable tiled PDFs** with `pdf-lib` (MIT): letter/A4 tiles with overlap marks, page grid and a test square.
3. **Photo import.** Trace a pattern from a photo with OpenCV.js (`@techstark/opencv-js`, Apache-2.0).
   No GPL tracers (no potrace).
4. More designs (Bella, Titan, …), Seamly2D/SVG exchange, and pattern-view measuring tools.

## Credits and licences

- **FreeSewing** (`@freesewing/core`, `brian`, `models`, `config`, `plugin-annotations` and their plugins), v4.10.2,
  MIT, © Joost De Cock and contributors. https://freesewing.eu, source on https://codeberg.org/freesewing/freesewing.
  The Brian body block, its sleeve (from `@freesewing/library`) and the preset measurement sets come from FreeSewing.
- **three.js** 0.187.0, MIT, © three.js authors. https://threejs.org. Includes OrbitControls and GLTF/OBJ/STL loaders.
- Transitive runtime deps: `bezier-js` (MIT), `lodash.*` (MIT), `hooks` (MIT).
- Build: Vite (MIT), TypeScript (Apache-2.0).

pattern-app itself is MIT licensed: © 2026 Benjamin Alexander Currie. See `LICENSE`.

## Known limitations

- The 3D view is a static warp (see the note above). There's no drape, no physics, and the seams aren't stitched:
  pieces sit next to each other on the body, and they can leave small gaps or overlaps at the side and shoulder.
- Ease is shown by inflating the body ring per piece. It isn't shared between front and back, so a piece with much more ease
  than its neighbour stands further off the body.
- At the shoulder tip, where the shoulder blend and the sleeve cap top meet, there can be small dark folded slivers.
  In the relaxed pose the upper arm can slightly cut into the side panels; T-pose avoids this.
- The sleeve cap is spread evenly along the warped armhole (an arc-length fraction). Cap ease is reported in the
  status line but isn't gathered visually. The 3D armhole is longer than the 2D one, because it's measured on the offset surface.
- Body anchors are simple: horizontal lines only use the height of the pinned points, and a single-point pin
  only fixes that point. A torso piece needs at least one vertical anchor (CF, CB or Side), or it's left out
  of 3D. Sleeves are placed by their cap seams instead. One-piece bodices wrap smoothly, but the ring inflation stretches them evenly around the body.
- The seam-allowance line and the FreeSewing annotations come from the unedited draft. On an edited piece they're dimmed,
  and only the outline follows your edits.
- Seam mismatch labels compare the edge lengths. They don't show where along the seam the difference is.
- The mannequin is a neutral, symmetric shape. Body depth is a fixed ratio of width, so it can't show
  posture, bust shape, seat projection or shoulder roundness.
- Only one design (Brian) is wired up so far. Other designs need `pieces`, `seams` and `anchors` entries in `src/designs.ts`.
- `npm audit` reports prototype-pollution advisories in `lodash.set`/`lodash.unset`, which come through `@freesewing/core`.
  They only matter when untrusted input reaches those calls. Imported project files are validated and
  only number, boolean or string values get through.
- The production bundle is about 900 kB (240 kB gzipped), mostly three.js and FreeSewing.
