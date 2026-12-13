// The project file: the small JSON document that describes one pattern.
// Lengths are millimetres, option values are FreeSewing settings (pct options are fractions: 0.15 = 15 %).
import type { FsOptionValue } from '@freesewing/brian'
import type { Unit } from './units'
import { UNITS } from './units'
import { DEFAULT_PRESET, findPreset } from './presets'
import { DEFAULT_DESIGN, findDesign } from './designs'

export const PROJECT_FORMAT = 'pattern-app/project'
export const PROJECT_VERSION = 1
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
  }
}

// Check anything that comes from outside (localStorage, imported files) before trusting it.
export function parseProject(data: unknown): Project {
  if (!data || typeof data !== 'object') throw new Error('Not a project file.')
  const d = data as Record<string, unknown>
  if (d.format !== PROJECT_FORMAT) throw new Error('Not a pattern-app project (format field missing).')
  if (d.version !== PROJECT_VERSION) throw new Error('Unsupported project version: ' + String(d.version))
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
  return p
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
