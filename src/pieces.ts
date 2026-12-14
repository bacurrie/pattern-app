// Pattern pieces as editable outlines.
// A piece is read from a drafted FreeSewing part: its "seam" path becomes a closed list of
// anchors (named after FreeSewing points) joined by line or cubic segments. Everything is in mm,
// in the part's own coordinates (y down), exactly as FreeSewing drew it.
import type { FsPart } from '@freesewing/brian'

export interface Pt { x: number; y: number }
export interface Anchor { name: string; p: Pt }
// Segment i runs from anchors[i] to anchors[(i + 1) % n]. c1 hangs off the start anchor, c2 off the end anchor.
export interface Segment { kind: 'line' | 'curve'; c1: Pt; c2: Pt }

export interface PieceMeta {
  id: string // FreeSewing part name, e.g. 'brian.front'
  label: string
  fold: [string, string] | null // cut-on-fold edge (anchor names); the piece is mirrored across it in 3D
  lines: string[] // inner FreeSewing paths to carry along (chest line, waist line ...)
}

export interface Piece {
  meta: PieceMeta
  anchors: Anchor[]
  segs: Segment[]
  points: Record<string, Pt> // every named FreeSewing point of the part (unedited)
  lines: { name: string; pts: Pt[] }[]
  notches: Pt[]
}

// Edits are a layer on top of the draft: deltas in mm keyed by anchor name.
// handles: '<anchor>.in' / '<anchor>.out' -> extra delta for that bezier handle.
export interface PieceEdits { points: Record<string, Pt>; handles: Record<string, Pt> }
export type Edits = Record<string, PieceEdits>

const add = (a: Pt, b?: Pt): Pt => (b ? { x: a.x + b.x, y: a.y + b.y } : { ...a })

// ---- Reading FreeSewing parts ----------------------------------------------

interface FsOp { type: string; to?: Pt; cp1?: Pt; cp2?: Pt }
interface FsPartFull extends FsPart {
  paths: Record<string, { ops: FsOp[] }>
  snippets: Record<string, { def: string; anchor: Pt }>
}

export function readPiece(part: FsPart, meta: PieceMeta): Piece | null {
  const p = part as FsPartFull
  const ops = p.paths?.seam?.ops
  if (!ops?.length) return null
  // A point object can carry several names (e.g. s3ArmholeSplit = shoulder). The last name
  // defined is the most specific one and stays the same when options split the points apart.
  const names = new Map<Pt, string>()
  for (const [k, v] of Object.entries(p.points)) if (!k.startsWith('_')) names.set(v, k)
  const nameOf = (pt: Pt, i: number): string => {
    const direct = names.get(pt)
    if (direct) return direct
    for (const [k, v] of Object.entries(p.points)) if (Math.hypot(v.x - pt.x, v.y - pt.y) < 0.01) return k
    return 'p' + i
  }
  const anchors: Anchor[] = []
  const segs: Segment[] = []
  ops.forEach((op, i) => {
    if (op.type === 'move' && op.to) anchors.push({ name: nameOf(op.to, i), p: { x: op.to.x, y: op.to.y } })
    else if ((op.type === 'line' || op.type === 'curve') && op.to) {
      const from = anchors[anchors.length - 1].p
      segs.push(op.type === 'curve' && op.cp1 && op.cp2
        ? { kind: 'curve', c1: { x: op.cp1.x, y: op.cp1.y }, c2: { x: op.cp2.x, y: op.cp2.y } }
        : { kind: 'line', c1: { ...from }, c2: { x: op.to.x, y: op.to.y } })
      anchors.push({ name: nameOf(op.to, i), p: { x: op.to.x, y: op.to.y } })
    }
  })
  // Closed outline: drop the repeated first anchor, or add a closing line.
  const first = anchors[0].p, last = anchors[anchors.length - 1].p
  if (Math.hypot(first.x - last.x, first.y - last.y) < 0.01) anchors.pop()
  else segs.push({ kind: 'line', c1: { ...last }, c2: { ...first } })
  // Unique names
  const seen = new Set<string>()
  for (const a of anchors) {
    let n = a.name, k = 2
    while (seen.has(n)) n = a.name + '#' + k++
    a.name = n
    seen.add(n)
  }
  const points: Record<string, Pt> = {}
  for (const [k, v] of Object.entries(p.points)) points[k] = { x: v.x, y: v.y }
  const lines = meta.lines.filter((n) => p.paths[n]).map((n) => ({ name: n, pts: opsToPolyline(p.paths[n].ops) }))
  const notches = Object.values(p.snippets ?? {}).filter((s) => s.def === 'notch' || s.def === 'bnotch').map((s) => ({ x: s.anchor.x, y: s.anchor.y }))
  return { meta, anchors, segs, points, lines, notches }
}

function opsToPolyline(ops: FsOp[]): Pt[] {
  const out: Pt[] = []
  for (const op of ops) {
    if (!op.to) continue
    if (op.type === 'curve' && op.cp1 && op.cp2 && out.length) {
      const a = out[out.length - 1]
      for (let i = 1; i <= 16; i++) out.push(bezier(a, op.cp1, op.cp2, op.to, i / 16))
    } else out.push({ x: op.to.x, y: op.to.y })
  }
  return out
}

// ---- Edits -------------------------------------------------------------------

export function applyEdits(base: Piece, e: PieceEdits | undefined): Piece {
  if (!e) return base
  const n = base.anchors.length
  const anchors = base.anchors.map((a) => ({ name: a.name, p: add(a.p, e.points[a.name]) }))
  const segs = base.segs.map((s, i) => {
    const a = base.anchors[i].name, b = base.anchors[(i + 1) % n].name
    if (s.kind === 'line') return { kind: 'line' as const, c1: anchors[i].p, c2: anchors[(i + 1) % n].p }
    return {
      kind: 'curve' as const,
      c1: add(add(s.c1, e.points[a]), e.handles[a + '.out']),
      c2: add(add(s.c2, e.points[b]), e.handles[b + '.in']),
    }
  })
  return { ...base, anchors, segs }
}

export const hasEdits = (e: PieceEdits | undefined): boolean =>
  !!e && (Object.keys(e.points).length > 0 || Object.keys(e.handles).length > 0)

// ---- Geometry --------------------------------------------------------------------

export function bezier(a: Pt, c1: Pt, c2: Pt, b: Pt, t: number): Pt {
  const u = 1 - t
  return {
    x: u * u * u * a.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * b.x,
    y: u * u * u * a.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * b.y,
  }
}

export function segPoint(piece: Piece, i: number, t: number): Pt {
  const n = piece.anchors.length
  const a = piece.anchors[i % n].p, b = piece.anchors[(i + 1) % n].p, s = piece.segs[i % n]
  if (s.kind === 'line') return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
  return bezier(a, s.c1, s.c2, b, t)
}

const STEPS = 24 // samples per segment

// The whole closed outline as a polygon.
export function outlinePolygon(piece: Piece): Pt[] {
  const out: Pt[] = []
  piece.segs.forEach((s, i) => {
    const steps = s.kind === 'line' ? 1 : STEPS
    for (let k = 0; k < steps; k++) out.push(segPoint(piece, i, k / steps))
  })
  return out
}

export function svgPathData(piece: Piece): string {
  const n = piece.anchors.length
  const f = (p: Pt) => p.x.toFixed(2) + ',' + p.y.toFixed(2)
  let d = 'M ' + f(piece.anchors[0].p)
  piece.segs.forEach((s, i) => {
    const b = piece.anchors[(i + 1) % n].p
    d += s.kind === 'line' ? ' L ' + f(b) : ' C ' + f(s.c1) + ' ' + f(s.c2) + ' ' + f(b)
  })
  return d + ' Z'
}

// A position on the outline: segment index + t. Anchors resolve exactly; other named
// FreeSewing points (e.g. sleeveTop) resolve to the nearest spot on the outline.
export interface OutlinePos { seg: number; t: number }

export function locate(piece: Piece, name: string): OutlinePos | null {
  const ai = piece.anchors.findIndex((a) => a.name === name)
  if (ai >= 0) return { seg: ai, t: 0 }
  const p = name.startsWith('@') ? extreme(piece, name) : piece.points[name]
  if (!p) return null
  let best = { seg: 0, t: 0, d: Infinity }
  piece.segs.forEach((_, i) => {
    for (let k = 0; k <= 64; k++) {
      const q = segPoint(piece, i, k / 64)
      const d = Math.hypot(q.x - p.x, q.y - p.y)
      if (d < best.d) best = { seg: i, t: k / 64, d }
    }
  })
  return { seg: best.seg, t: best.t }
}

// Synthetic point names that follow the edited outline: @top, @bottom, @left, @right.
export const EXTREMES = ['@top', '@bottom', '@left', '@right']
function extreme(piece: Piece, name: string): Pt | undefined {
  const poly = outlinePolygon(piece)
  const key: Record<string, (a: Pt, b: Pt) => boolean> = {
    '@top': (a, b) => a.y < b.y, '@bottom': (a, b) => a.y > b.y, '@left': (a, b) => a.x < b.x, '@right': (a, b) => a.x > b.x,
  }
  const better = key[name]
  return better ? poly.reduce((m, q) => (better(q, m) ? q : m)) : undefined
}

// Walk forward along the outline from one named point to another.
export function edgePolyline(piece: Piece, from: string, to: string): Pt[] {
  const a = locate(piece, from), b = locate(piece, to)
  if (!a || !b) return []
  const n = piece.segs.length
  const out: Pt[] = []
  let seg = a.seg, t = a.t
  for (let guard = 0; guard <= n + 1; guard++) {
    const endT = seg === b.seg && (b.t > t || (guard > 0 && b.t >= t)) ? b.t : 1
    const steps = piece.segs[seg].kind === 'line' ? 1 : Math.max(2, Math.ceil(STEPS * (endT - t)))
    for (let k = 0; k < steps; k++) out.push(segPoint(piece, seg, t + ((endT - t) * k) / steps))
    if (endT === b.t && seg === b.seg) break
    seg = (seg + 1) % n
    t = 0
  }
  out.push(segPoint(piece, b.seg, b.t))
  return out
}

export function polylineLength(pts: Pt[]): number {
  let L = 0
  for (let i = 1; i < pts.length; i++) L += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
  return L
}

// Point at a fraction (0..1) of a polyline's length.
export function alongPolyline(pts: Pt[], f: number): Pt {
  const total = polylineLength(pts)
  let target = Math.min(Math.max(f, 0), 1) * total
  for (let i = 1; i < pts.length; i++) {
    const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y)
    if (target <= d || i === pts.length - 1) {
      const u = d > 0 ? Math.min(target / d, 1) : 0
      return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * u, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * u }
    }
    target -= d
  }
  return pts[0] ?? { x: 0, y: 0 }
}

export function pointInPolygon(p: Pt, poly: Pt[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function bounds(pts: Pt[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  for (const p of pts) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
  }
  return { minX, minY, maxX, maxY }
}
