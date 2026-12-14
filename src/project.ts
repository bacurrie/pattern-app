// The project file: the small JSON document that describes one pattern.
// Lengths are millimetres, option values are FreeSewing settings (pct options are fractions: 0.15 = 15 %).
import type { FsOptionValue } from '@freesewing/brian'
import type { Unit } from './units'
import { UNITS } from './units'
import { DEFAULT_PRESET, findPreset } from './presets'
import { DEFAULT_DESIGN, findDesign } from './designs'
import type { Edits, Pt } from './pieces'
import type { BodyAnchor, Edge, Seam } from './seams'
import { BODY_LINES } from './seams'

export const PROJECT_FORMAT = 'pattern-app/project'
export const PROJECT_VERSION = 2 // v1 files (no layout/edits/seams) still load
const STORAGE_KEY = 'pattern-app:project'

export interface Project {
  format: typeof PROJECT_FORMAT
  version: typeof PROJECT_VERSION
  name: string
  design: string
  preset: string | null // null once measurements are edited by hand
  units: Unit
  measurements: Record<string, number>
  options: Record<string, FsOptionValue>
  sa: number // seam allowance in mm
  complete: boolean // draw annotations (titles, grainlines, notches)
  layout: Record<string, Pt> // per piece: extra offset on the sheet, mm
  edits: Edits // per piece: point/handle offsets on top of the draft, mm
  seams: Seam[] | null // null = the design's default seams
  anchors: BodyAnchor[] | null // null = the design's default body anchors
}

export function newProject(presetId: string = DEFAULT_PRESET): Project {
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    name: 'Untitled block',
    design: DEFAULT_DESIGN,
    preset: presetId,
    units: 'cm',
    measurements: { ...(findPreset(presetId)?.measurements ?? {}) },
    options: {},
    sa: 10,
    complete: true,
    layout: {},
    edits: {},
    seams: null,
    anchors: null,
  }
}

// Check anything that comes from outside (localStorage, imported files) before trusting it.
export function parseProject(data: unknown): Project {
  if (!data || typeof data !== 'object') throw new Error('Not a project file.')
  const d = data as Record<string, unknown>
  if (d.format !== PROJECT_FORMAT) throw new Error('Not a pattern-app project (format field missing).')
  if (d.version !== 1 && d.version !== PROJECT_VERSION) throw new Error('Unsupported project version: ' + String(d.version))
  const design = typeof d.design === 'string' && findDesign(d.design) ? d.design : null
  if (!design) throw new Error('Unknown design: ' + String(d.design))
  const p = newProject()
  p.name = typeof d.name === 'string' ? d.name : p.name
  p.design = design
  p.preset = typeof d.preset === 'string' && findPreset(d.preset) ? d.preset : null
  p.units = UNITS.includes(d.units as Unit) ? (d.units as Unit) : p.units
  p.measurements = pickNumbers(d.measurements)
  p.options = pickOptions(d.options)
  p.sa = typeof d.sa === 'number' && d.sa >= 0 ? d.sa : p.sa
  p.complete = typeof d.complete === 'boolean' ? d.complete : p.complete
  // v2 additions
  p.layout = pickPts(d.layout)
  p.edits = {}
  if (d.edits && typeof d.edits === 'object')
    for (const [k, v] of Object.entries(d.edits as Record<string, Record<string, unknown>>))
      p.edits[k] = { points: pickPts(v?.points), handles: pickPts(v?.handles) }
  p.seams = Array.isArray(d.seams) ? d.seams.flatMap(pickSeam) : null
  p.anchors = Array.isArray(d.anchors) ? d.anchors.flatMap(pickAnchor) : null
  return p
}

function pickPts(v: unknown): Record<string, Pt> {
  const out: Record<string, Pt> = {}
  if (v && typeof v === 'object')
    for (const [k, q] of Object.entries(v as Record<string, { x?: unknown; y?: unknown }>))
      if (q && typeof q.x === 'number' && typeof q.y === 'number' && Number.isFinite(q.x) && Number.isFinite(q.y)) out[k] = { x: q.x, y: q.y }
  return out
}
const str = (v: unknown): v is string => typeof v === 'string' && v.length > 0 && v.length < 200
function pickEdge(v: unknown): Edge | null {
  const e = v as Record<string, unknown>
  return e && str(e.piece) && str(e.from) && str(e.to) ? { piece: e.piece, from: e.from, to: e.to } : null
}
function pickSeam(v: unknown): Seam[] {
  const s = v as Record<string, unknown>
  const a = pickEdge(s?.a), b = pickEdge(s?.b)
  return s && str(s.id) && a && b ? [{ id: s.id, a, b, flip: s.flip === true }] : []
}
function pickAnchor(v: unknown): BodyAnchor[] {
  const s = v as Record<string, unknown>
  if (!s || !str(s.id) || !str(s.piece) || !str(s.from) || !BODY_LINES.some((l) => l.id === s.line)) return []
  return [{ id: s.id, piece: s.piece, from: s.from, to: str(s.to) ? s.to : undefined, line: s.line as BodyAnchor['line'] }]
}

function pickNumbers(v: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  if (v && typeof v === 'object')
    for (const [k, n] of Object.entries(v)) if (typeof n === 'number' && Number.isFinite(n)) out[k] = n
  return out
}

function pickOptions(v: unknown): Record<string, FsOptionValue> {
  const out: Record<string, FsOptionValue> = {}
  if (v && typeof v === 'object')
    for (const [k, o] of Object.entries(v))
      if (typeof o === 'number' || typeof o === 'boolean' || typeof o === 'string') out[k] = o
  return out
}

export function saveLocal(p: Project): void {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(p)) } catch { /* storage full or disabled */ }
}

export function loadLocal(): Project | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    return raw ? parseProject(JSON.parse(raw)) : null
  } catch {
    return null
  }
}

export function downloadProject(p: Project): void {
  const blob = new Blob([JSON.stringify(p, null, 2) + '\n'], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = (p.name.trim() || 'pattern').replace(/[^\w.-]+/g, '-') + '.pattern.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export async function readProjectFile(file: File): Promise<Project> {
  return parseProject(JSON.parse(await file.text()))
}
