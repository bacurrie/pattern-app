# pattern-app

Free, open-source sewing pattern software. Draft a block from body measurements, edit it,
and see the proportions on a 3D mannequin as you go. Working name; rename freely.

- **Pattern editing.** Pick a preset measurement set or type your own (mm, cm or inches).
  Adjust the design options (ease, lengths, advanced shaping). The flat pattern redraws live
  as SVG in millimetres, with piece titles, grainline / cut-on-fold marks and notches from FreeSewing.
  Drag to pan, use the wheel or pinch to zoom, or **Fit**.
- **3D preview.** A neutral parametric mannequin scaled to the measurements, with an approximate
  garment shell over it built from the drafted pattern's key dimensions. Drag to rotate, scroll to zoom,
  right-drag to pan, or use the buttons, including **Reset view**.
- **3D model mode.** Open a local .glb, .gltf (self-contained), .obj or .stl file in the same viewer,
  for objects that aren't garments.
- **Projects.** The measurements, options and design are a small JSON document. It autosaves
  in the browser (localStorage), and you can export or import it as a .json file.

> **The 3D view is a proportion preview, not a cloth simulation.** The mannequin is a lofted
> stack of ellipses. The garment is a smooth shell through rings at the hem, waist, chest, shoulder
> and neckline, sized from the pattern's circumferences and lengths. It shows ease and length
> changes at the right scale and in the right place. It doesn't show drape, folds, fabric
> behaviour or the exact fit of seams.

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
| `src/three/body.ts` | Pure maths: mannequin rings and limbs from measurements; garment shell from metrics |
| `src/three/viewer.ts` | three.js scene, OrbitControls, on-demand rendering, model mode |
| `src/three/model-loader.ts` | .glb / .gltf / .obj / .stl loading |
| `src/main.ts` | Wiring: project → draft → both views |

Data flow: **project → `draftProject()` → { svg, metrics } → pattern view + `buildBody()`/`buildGarment()` → 3D**.
Because drafting returns plain data (an SVG string in mm plus numbers), the planned projection and print
modes can take the same result without touching the editor.

### Adding a design
Install a FreeSewing design, for example `npm i @freesewing/bella@4.10.2`. Add an entry to `DESIGNS` in
`src/designs.ts` with a `metrics()` function that reads its key points.

### Project file (v1)

    {
      "format": "pattern-app/project", "version": 1,
      "name": "Untitled block", "design": "brian",
      "preset": "cisMaleAdult40",          // null once measurements are edited
      "units": "cm",                        // display only; values are mm
      "measurements": { "chest": 1053, ... },
      "options": { "chestEase": 0.2 },      // only non-default values; pct options are fractions
      "sa": 10, "complete": true
    }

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
- **3D:** `--viewer-bg`, `--viewer-grid`, `--mannequin-color`, `--garment-color`, `--garment-line`, `--garment-opacity` (read once at start-up)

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

- The garment shell is approximate (see the note above). The front and back are drawn as one tube with
  the same depth ratio as the body. The armhole and sleeve cap are not modelled; sleeves are
  tubes from the shoulder at a fixed A-pose angle. Where the pattern is smaller than the body
  (negative ease), the shell sits just outside the body, and the status line names the spot.
- The mannequin is a neutral, symmetric shape. Body depth is a fixed ratio of width, so it can't show
  posture, bust shape, seat projection or shoulder roundness.
- Only one design (Brian) is wired up so far.
- `npm audit` reports prototype-pollution advisories in `lodash.set`/`lodash.unset`, which come through `@freesewing/core`.
  They only matter when untrusted input reaches those calls. Imported project files are validated and
  only number, boolean or string values get through.
- The production bundle is about 900 kB (240 kB gzipped), mostly three.js and FreeSewing.
