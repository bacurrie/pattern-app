// Drafting: project in, SVG + key dimensions out. No DOM here, so projection and
// print/tiling modes can reuse the same result later.
import type { FsOptionConfig, FsOptionValue } from '@freesewing/brian'
import type { Project } from './project'
import type { GarmentMetrics } from './designs'
import { findDesign } from './designs'
import type { Piece } from './pieces'
import { readPiece } from './pieces'
import { i18n as annotationsI18n } from '@freesewing/plugin-annotations'

export interface DraftResult {
  svg: string
  metrics: GarmentMetrics | null
  errors: string[]
  warnings: string[]
  missing: string[] // required measurements not filled in
  pieces: Piece[] // unedited outlines read from the draft
}

export function draftProject(project: Project): DraftResult {
  const design = findDesign(project.design)
  if (!design) return { svg: '', metrics: null, errors: ['Unknown design ' + project.design], warnings: [], missing: [], pieces: [] }
  const missing = design.Design.patternConfig.measurements.filter((m) => !(project.measurements[m] > 0))
  if (missing.length) return { svg: '', metrics: null, errors: [], warnings: [], missing, pieces: [] }
  try {
    // FreeSewing writes translation keys ("brian:chestLine") into the SVG; turn them into English.
    const strings: Record<string, string> = { ...annotationsI18n.en }
    for (const [k, v] of Object.entries(design.i18n.en.s)) strings[design.id + ':' + k] = v
    for (const [k, v] of Object.entries(design.i18n.en.p)) strings[design.id + ':' + k] = v
    const translate = (_locale: string, text: string) =>
      String(text).replace(/[a-z][\w-]*:[A-Za-z][\w.]*/g, (key) => strings[key] ?? humanize(key.split(':')[1]))
    const pattern = new design.Design({
      measurements: project.measurements,
      options: project.options,
      sa: project.sa,
      complete: project.complete,
      units: project.units === 'in' ? 'imperial' : 'metric',
    }).on('insertText', translate).draft()
    const svg = pattern.render()
    const logs = pattern.getLogs().pattern
    const parts = pattern.parts[0] ?? {}
    const pieces = design.pieces.flatMap((meta) => {
      const piece = parts[meta.id] ? readPiece(parts[meta.id], meta) : null
      return piece ? [piece] : []
    })
    return { svg, metrics: design.metrics(parts), errors: logs.error.map(String), warnings: logs.warn.map(String), missing, pieces }
  } catch (err) {
    return { svg: '', metrics: null, errors: [String(err)], warnings: [], missing, pieces: [] }
  }
}

// ---- Option helpers --------------------------------------------------------

export interface OptionInfo {
  name: string
  config: FsOptionConfig
  group: string // top-level FreeSewing menu: fit, style, advanced ...
  kind: 'pct' | 'deg' | 'mm' | 'count' | 'bool' | 'list'
}

export function optionDefault(c: FsOptionConfig): FsOptionValue {
  if (c.pct !== undefined) return c.pct / 100
  if (c.bool !== undefined) return c.bool
  if (c.deg !== undefined) return c.deg
  if (c.mm !== undefined) return c.mm
  if (c.count !== undefined) return c.count
  return c.dflt ?? ''
}

export function listOptions(project: Project): OptionInfo[] {
  const design = findDesign(project.design)
  if (!design) return []
  const out: OptionInfo[] = []
  const configs = design.Design.patternConfig.options
  const merged: Record<string, unknown> = {}
  for (const [name, c] of Object.entries(configs)) if (typeof c === 'object') merged[name] = project.options[name] ?? optionDefault(c)
  for (const [name, c] of Object.entries(configs)) {
    if (typeof c !== 'object') continue // static constants
    let menu = c.menu
    if (typeof menu === 'function') {
      try { menu = menu({ measurements: project.measurements }, merged) } catch { menu = false }
    }
    if (!menu) continue
    const kind = c.pct !== undefined ? 'pct' : c.bool !== undefined ? 'bool' : c.deg !== undefined ? 'deg'
      : c.mm !== undefined ? 'mm' : c.count !== undefined ? 'count' : 'list'
    out.push({ name, config: c, group: String(menu).split('.')[0], kind })
  }
  return out
}

function humanize(key: string): string {
  const words = key.replace(/([A-Z])/g, ' $1').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
