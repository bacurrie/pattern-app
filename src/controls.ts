// Builds the controls panel (measurements, options) from the design's config.
// The static parts of the panel live in index.html; this file fills in the lists.
import type { Project } from './project'
import type { OptionInfo } from './draft'
import { listOptions, optionDefault } from './draft'
import { findDesign } from './designs'
import { MANNEQUIN_MEASUREMENTS, isDegree, labelFor } from './measurements'
import { PRESETS } from './presets'
import { fromUnit, stepFor, toUnit } from './units'

type Change = (rebuild?: boolean) => void

// Tiny DOM helper: el('label', { for: 'x' }, 'text', child)
function el<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, string> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
  node.append(...kids)
  return node
}

export function fillPresetSelect(select: HTMLSelectElement, project: Project): void {
  select.replaceChildren(el('option', { value: '' }, 'Custom measurements'), ...PRESETS.map((p) => el('option', { value: p.id }, p.label)))
  select.value = project.preset ?? ''
}

export function renderMeasurements(host: HTMLElement, project: Project, onChange: Change): void {
  const design = findDesign(project.design)
  if (!design) return
  const { measurements, optionalMeasurements } = design.Design.patternConfig
  const groups: [string, string[]][] = [
    ['Needed by the pattern', measurements],
    ['Optional', optionalMeasurements],
    ['Mannequin only', MANNEQUIN_MEASUREMENTS.filter((m) => !measurements.includes(m) && !optionalMeasurements.includes(m))],
  ]
  host.replaceChildren()
  for (const [title, names] of groups) {
    if (!names.length) continue
    const box = el('div', { class: 'field-group' }, el('h3', {}, title))
    for (const name of names) {
      const id = 'm-' + name
      const deg = isDegree(name)
      const unit = deg ? '°' : project.units
      const value = project.measurements[name]
      const input = el('input', {
        id, type: 'number', inputmode: 'decimal', min: '0',
        step: deg ? '0.5' : stepFor(project.units),
        value: value === undefined ? '' : String(deg ? value : toUnit(value, project.units)),
      })
      if (measurements.includes(name)) input.required = true
      input.addEventListener('input', () => {
        const v = parseFloat(input.value)
        if (Number.isFinite(v) && v > 0) project.measurements[name] = deg ? v : fromUnit(v, project.units)
        else delete project.measurements[name]
        project.preset = null
        onChange()
      })
      box.append(el('div', { class: 'field' }, el('label', { for: id }, labelFor(name)), input, el('span', { class: 'unit', 'aria-hidden': 'true' }, unit)))
    }
    host.append(box)
  }
}

const GROUP_TITLES: Record<string, string> = { fit: 'Fit', style: 'Style', advanced: 'Advanced' }

export function renderOptions(host: HTMLElement, project: Project, onChange: Change): void {
  const design = findDesign(project.design)
  if (!design) return
  const options = listOptions(project)
  const groups = [...new Set(options.map((o) => o.group))]
  host.replaceChildren()
  for (const g of groups) {
    const details = el('details', {}, el('summary', {}, GROUP_TITLES[g] ?? labelFor(g)))
    details.open = g !== 'advanced'
    for (const o of options.filter((x) => x.group === g)) details.append(optionField(o, project, design.i18n.en.o[o.name], onChange))
    host.append(details)
  }
}

function optionField(o: OptionInfo, project: Project, text: { t: string; d: string } | undefined, onChange: Change): HTMLElement {
  const id = 'o-' + o.name
  const c = o.config
  const current = project.options[o.name] ?? optionDefault(c)
  const label = el('label', { for: id, title: text?.d ?? '' }, text?.t ?? labelFor(o.name))
  const set = (v: number | boolean | string) => {
    if (v === optionDefault(c)) delete project.options[o.name]
    else project.options[o.name] = v
    // Some options show/hide others (e.g. legacy armhole depth), so rebuild on toggles.
    onChange(o.kind === 'bool' || o.kind === 'list')
  }
  if (o.kind === 'bool') {
    const input = el('input', { id, type: 'checkbox' })
    input.checked = Boolean(current)
    input.addEventListener('change', () => set(input.checked))
    return el('div', { class: 'field field-check' }, input, label)
  }
  if (o.kind === 'list') {
    const select = el('select', { id }, ...(c.list ?? []).map((v) => el('option', { value: String(v) }, String(v))))
    select.value = String(current)
    select.addEventListener('change', () => set(select.value))
    return el('div', { class: 'field' }, label, select)
  }
  // Numeric: pct shows as percent, the rest as-is.
  const isPct = o.kind === 'pct'
  const shown = (v: number) => (isPct ? Math.round(v * 1000) / 10 : v)
  const descId = id + '-desc'
  const range = el('input', {
    id, type: 'range', min: String(c.min ?? 0), max: String(c.max ?? 100), step: isPct ? '0.5' : '1',
    value: String(shown(Number(current))), 'aria-describedby': descId,
  })
  const out = el('output', { for: id, id: descId }, shown(Number(current)) + (isPct ? ' %' : o.kind === 'deg' ? '°' : o.kind === 'mm' ? ' mm' : ''))
  range.addEventListener('input', () => {
    const v = parseFloat(range.value)
    out.textContent = v + (isPct ? ' %' : o.kind === 'deg' ? '°' : o.kind === 'mm' ? ' mm' : '')
    set(isPct ? v / 100 : v)
  })
  return el('div', { class: 'field field-range' }, label, range, out)
}
