// Wires the page together: project state -> draft -> pattern view + 3D view.
import './style.css'
import type { Project } from './project'
import { downloadProject, loadLocal, newProject, readProjectFile, saveLocal } from './project'
import { draftProject } from './draft'
import type { DraftResult } from './draft'
import { Editor } from './editor'
import { SeamTool } from './seam-tool'
import { AnchorTool } from './anchor-tool'
import { buildBodyGrid, GRID_LINES } from './three/body-grid'
import type { Tool } from './editor'
import { applyEdits } from './pieces'
import type { Piece } from './pieces'
import { DESIGNS } from './designs'
import { findPreset } from './presets'
import { fillPresetSelect, renderMeasurements, renderOptions } from './controls'
import { PatternView } from './pattern-view'
import { Viewer } from './three/viewer'
import type { ViewerMode } from './three/viewer'
import { buildBody } from './three/body'
import type { Pose } from './three/body'
import { warpPieces } from './three/warp'
import { findDesign } from './designs'
import { formatLength } from './units'
import type { Unit } from './units'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

let project: Project = loadLocal() ?? newProject()
let pose: Pose = 'relaxed'
let lastWarp: ReturnType<typeof warpPieces> | null = null
let lastPieces = new Map<string, Piece>()

const patternView = new PatternView($('pattern-stage'))
const editor = new Editor(patternView, {
  project: () => project,
  changed: () => update(),
  status: (t) => { $('editor-status').textContent = t },
})

const seamTool = new SeamTool(editor, patternView, {
  project: () => project,
  design: () => findDesign(project.design),
  changed: () => update(),
  status: (t) => { $('editor-status').textContent = t },
}, $('seam-list'))

const anchorTool = new AnchorTool(seamTool, editor, {
  project: () => project,
  design: () => findDesign(project.design),
  changed: () => update(),
  status: (t) => { $('editor-status').textContent = t },
}, $('pin-bar'), $('pin-line') as HTMLSelectElement, $('anchor-list'))
let showGrid = true

// Drafting is the slow part; edits and layout changes reuse the last draft.
let draftKey = ''
let draftCache: DraftResult | null = null
function draftCached(): DraftResult {
  const key = JSON.stringify([project.design, project.measurements, project.options, project.sa, project.complete, project.units])
  if (key !== draftKey || !draftCache) {
    draftCache = draftProject(project)
    draftKey = key
  }
  return draftCache
}
const viewer = new Viewer($('viewer-stage'))

// ---- Redraw (coalesced to one per animation frame) -------------------------
let queued = false
function update(): void {
  if (queued) return
  queued = true
  requestAnimationFrame(() => {
    queued = false
    redraw()
  })
}

function redraw(): void {
  const result = draftCached()
  const status = $('pattern-status')
  if (result.missing.length) {
    patternView.clear()
    status.textContent = 'Fill in: ' + result.missing.join(', ')
  } else if (result.errors.length) {
    patternView.clear()
    status.textContent = 'FreeSewing could not draft this: ' + result.errors[0]
  } else {
    patternView.show(result.svg)
    status.textContent = 'Front and back are half pieces (cut on the fold). Drawn in millimetres.'
  }
  // Manual edits sit on top of the parametric draft.
  const pieces = new Map<string, Piece>(result.pieces.map((p) => [p.meta.id, applyEdits(p, project.edits[p.meta.id])]))
  seamTool.setPieces(pieces)
  anchorTool.setPieces(pieces)
  lastPieces = pieces
  editor.render(pieces)

  const body = buildBody(project.measurements, pose)
  const design = findDesign(project.design)
  const warp = design && pieces.size
    ? warpPieces(body, pieces, project.anchors ?? design.anchors, project.seams ?? design.seams, design.highlights)
    : null
  viewer.setFigure(body, warp)
  viewer.setOverlay(showGrid ? buildBodyGrid(body, getComputedStyle(document.documentElement).getPropertyValue('--body-grid').trim() || '#7cf2c4') : null)
  lastWarp = warp

  const m = result.metrics
  const u = project.units
  $('preview-status').textContent = m
    ? 'Chest ' + formatLength(m.chestCirc, u) + ' (' + ease(m.chestCirc, project.measurements.chest, u) + ' ease) · length ' + formatLength(m.length, u) +
      ' · sleeve ' + formatLength(m.sleeveLength, u) +
      (warp?.cap ? ' · sleeve cap ease ' + signed(warp.cap.capLength - warp.cap.armholeLength, u) + ' (cap ' + formatLength(warp.cap.capLength, u) + ', armhole ' + formatLength(warp.cap.armholeLength, u) + '; spread evenly along the 3D armhole)' : '')
    : 'Mannequin only (no pattern drafted).'
  saveLocal(project)
}

function signed(mm: number, u: Unit): string {
  return (mm >= 0 ? '+' : '−') + formatLength(Math.abs(mm), u)
}

function ease(garment: number, body: number | undefined, u: Unit): string {
  if (!body) return '?'
  const d = garment - body
  return (d >= 0 ? '+' : '−') + formatLength(Math.abs(d), u)
}

// ---- Controls ---------------------------------------------------------------
const onChange = (rebuild = false) => {
  if (rebuild) renderOptions($('options'), project, onChange)
  ;($('preset') as HTMLSelectElement).value = project.preset ?? ''
  update()
}

function syncForm(): void {
  ;($('project-name') as HTMLInputElement).value = project.name
  const design = $('design') as HTMLSelectElement
  design.replaceChildren(...DESIGNS.map((d) => new Option(d.label, d.id)))
  design.value = project.design
  fillPresetSelect($('preset') as HTMLSelectElement, project)
  for (const r of document.querySelectorAll<HTMLInputElement>('input[name="units"]')) r.checked = r.value === project.units
  ;($('sa') as HTMLInputElement).value = String(project.sa)
  ;($('complete') as HTMLInputElement).checked = project.complete
  renderMeasurements($('measurements'), project, onChange)
  renderOptions($('options'), project, onChange)
  update()
}

$('project-name').addEventListener('input', (e) => {
  project.name = (e.target as HTMLInputElement).value
  saveLocal(project)
})
$('design').addEventListener('change', (e) => {
  project.design = (e.target as HTMLSelectElement).value
  project.options = {}
  syncForm()
})
$('preset').addEventListener('change', (e) => {
  const preset = findPreset((e.target as HTMLSelectElement).value)
  if (!preset) return
  project.preset = preset.id
  project.measurements = { ...preset.measurements }
  renderMeasurements($('measurements'), project, onChange)
  update()
})
for (const r of document.querySelectorAll<HTMLInputElement>('input[name="units"]'))
  r.addEventListener('change', () => {
    project.units = r.value as Unit
    renderMeasurements($('measurements'), project, onChange)
    update()
  })
$('sa').addEventListener('input', (e) => {
  const v = parseFloat((e.target as HTMLInputElement).value)
  if (Number.isFinite(v) && v >= 0) project.sa = v
  update()
})
$('complete').addEventListener('change', (e) => {
  project.complete = (e.target as HTMLInputElement).checked
  update()
})
$('export').addEventListener('click', () => downloadProject(project))
$('import').addEventListener('change', async (e) => {
  const input = e.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  try {
    project = await readProjectFile(file)
    $('project-status').textContent = 'Imported ' + file.name + '.'
    syncForm()
  } catch (err) {
    $('project-status').textContent = 'Could not import: ' + (err instanceof Error ? err.message : String(err))
  }
  input.value = ''
})
$('start-over').addEventListener('click', () => {
  if (!confirm('Start a new project from the default preset? Export first if you want to keep this one.')) return
  project = newProject()
  syncForm()
})

// ---- Views ------------------------------------------------------------------
$('pattern-zoom-in').addEventListener('click', () => patternView.zoomBy(0.8))
$('pattern-zoom-out').addEventListener('click', () => patternView.zoomBy(1.25))
$('pattern-fit').addEventListener('click', () => patternView.fit())
for (const r of document.querySelectorAll<HTMLInputElement>('input[name="tool"]'))
  r.addEventListener('change', () => {
    editor.setTool(r.value as Tool)
    $('pin-bar').hidden = r.value !== 'seams'
  })
document.addEventListener('keydown', (e) => {
  const t = e.target as HTMLElement
  if (t instanceof HTMLInputElement || t instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return
  const tool = ({ v: 'move', a: 'direct', s: 'seams' } as Record<string, Tool>)[e.key.toLowerCase()]
  if (!tool) return
  const radio = document.querySelector<HTMLInputElement>('input[name="tool"][value="' + tool + '"]')
  if (radio) { radio.checked = true; editor.setTool(tool); $('pin-bar').hidden = tool !== 'seams' }
})
$('reset-piece').addEventListener('click', () => editor.resetPiece())
$('show-seams').addEventListener('change', (e) => {
  seamTool.show = (e.target as HTMLInputElement).checked
  editor.redecorate()
})
$('reset-seams').addEventListener('click', () => seamTool.resetToDefaults())
$('reset-anchors').addEventListener('click', () => anchorTool.resetToDefaults())
$('pin-btn').addEventListener('click', () => anchorTool.pin())
$('pin-cancel').addEventListener('click', () => seamTool.cancel())
$('pick-points').addEventListener('change', (e) => { seamTool.pointMode = (e.target as HTMLInputElement).checked })
$('show-grid').addEventListener('change', (e) => {
  showGrid = (e.target as HTMLInputElement).checked
  $('grid-legend').hidden = !showGrid
  update()
})
$('grid-legend').querySelector('span:last-child')!.textContent = 'Body grid: ' + GRID_LINES.join(' · ')
$('pattern-stage').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && seamTool.pending) seamTool.cancel()
})
$('undo').addEventListener('click', () => editor.undo())
$('redo').addEventListener('click', () => editor.redo())
$('rotate-left').addEventListener('click', () => viewer.rotateBy(-Math.PI / 8))
$('rotate-right').addEventListener('click', () => viewer.rotateBy(Math.PI / 8))
$('zoom-in').addEventListener('click', () => viewer.zoomBy(0.8))
$('zoom-out').addEventListener('click', () => viewer.zoomBy(1.25))
$('reset-view').addEventListener('click', () => viewer.resetView())
for (const r of document.querySelectorAll<HTMLInputElement>('input[name="pose"]'))
  r.addEventListener('change', () => {
    pose = r.value as Pose
    update()
  })
for (const r of document.querySelectorAll<HTMLInputElement>('input[name="mode"]'))
  r.addEventListener('change', () => {
    const mode = r.value as ViewerMode
    $('model-bar').hidden = mode !== 'model'
    viewer.setMode(mode)
  })
$('model-file').addEventListener('change', async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return
  try {
    $('preview-status').textContent = await viewer.loadModel(file)
  } catch (err) {
    $('preview-status').textContent = 'Could not open ' + file.name + ': ' + (err instanceof Error ? err.message : String(err))
  }
})

syncForm()

// Handle for automated screenshots and debugging in the browser console.
declare global { interface Window { patternApp?: { update: () => void; viewer: Viewer; project: () => Project; warp: () => unknown; anchorPos: (piece: string, name: string) => { x: number; y: number } | undefined } } }
window.patternApp = {
  update: () => update(),
  viewer, project: () => project, warp: () => lastWarp,
  anchorPos: (piece, name) => lastPieces.get(piece)?.anchors.find((a) => a.name === name)?.p,
}
void editor
