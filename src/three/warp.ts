// Warp the flat pattern pieces onto the mannequin.
// Each piece keeps its own drafted shape. A point (u, v) on a piece (mm, y down) goes to a
// height on the body (from the piece's horizontal anchors, e.g. chest and waist lines) and to an
// angle around that cross-section. The angle comes from arc length between the piece's vertical
// anchors (fold -> CF, side seam -> Side ...). If a piece is wider than the body between two anchors,
// its ring is inflated by the difference, and that difference is the ease. Shoulder anchors close the
// panel over the top of the shoulder. Sleeves hang from the 3D armhole: their cap edge is put
// on the armhole line by arc length, using the seam pairs.
// No physics: it's a static, proportional wrap.
import type { BodyFrame, Ring } from './body'
import { bodyRingAt } from './body'
import type { Piece, Pt } from '../pieces'
import { alongPolyline, bounds, edgePolyline, outlinePolygon, pointInPolygon, polylineLength } from '../pieces'
import type { BodyAnchor, BodyLine, Seam } from '../seams'
import { bodyLineInfo } from '../seams'

export type V3 = [number, number, number]

export interface Highlight { piece: string; from: string; to: string; kind: 'armhole' | 'neck' | 'hem' }

export interface PanelData {
  id: string
  label: string
  side: 1 | -1 // -1 = the mirrored copy (left sleeve)
  positions: Float32Array // mm
  uvs: Float32Array
  indices: Uint32Array
  // 2D drawing (piece coordinates, already mirrored for folded pieces), for the texture
  poly: Pt[]
  lines: Pt[][]
  highlights: { kind: Highlight['kind']; pts: Pt[] }[]
  notches: Pt[]
  foldX: number | null
  box: { minX: number; minY: number; maxX: number; maxY: number }
}

export interface WarpResult {
  panels: PanelData[]
  tubes: { kind: 'armhole' | 'neck'; pts: V3[] }[]
  cap: { capLength: number; armholeLength: number; armhole3d: number } | null // armholeLength is the flat (2D) seam length
}

const GAP = 6 // mm clearance between body and garment
const SHOULDER_BLEND = 70 // mm below the shoulder seam over which panels curve onto the top of the shoulder
const EASE_FADE = 100 // mm over which ring inflation fades out above/below the anchored rows
const ROW_STEP = 5

export function lineHeight(body: BodyFrame, line: BodyLine): number | null {
  const L = body.levels
  const map: Partial<Record<BodyLine, number>> = {
    NeckBase: L.neckBase, Armscye: L.armpit, Chest: L.chest, Underbust: L.underbust,
    Waist: L.waist, HighHip: L.highHip, Hip: L.seat,
  }
  return map[line] ?? null
}
const LINE_ANGLE: Partial<Record<BodyLine, number>> = { CF: 0, CB: Math.PI, Side: Math.PI / 2 }

// ---- Ring arc-length tables ----------------------------------------------------
const N_ARC = 256
interface ArcRing { rx: number; rz: number; cum: Float64Array; P: number }
function arcRing(r: Ring): ArcRing {
  const rx = r.rx + GAP, rz = r.rz + GAP
  const cum = new Float64Array(N_ARC + 1)
  let px = 0, pz = rz
  for (let i = 1; i <= N_ARC; i++) {
    const t = (i / N_ARC) * Math.PI * 2
    const x = rx * Math.sin(t), z = rz * Math.cos(t)
    cum[i] = cum[i - 1] + Math.hypot(x - px, z - pz)
    px = x; pz = z
  }
  return { rx, rz, cum, P: cum[N_ARC] }
}
function arcOf(R: ArcRing, theta: number): number {
  const TWO = Math.PI * 2
  const k = Math.floor(theta / TWO)
  const f = ((theta - k * TWO) / TWO) * N_ARC
  const i = Math.min(Math.floor(f), N_ARC - 1)
  return k * R.P + R.cum[i] + (R.cum[i + 1] - R.cum[i]) * (f - i)
}
function thetaOf(R: ArcRing, a: number): number {
  const TWO = Math.PI * 2
  const k = Math.floor(a / R.P)
  const r = a - k * R.P
  let lo = 0, hi = N_ARC
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (R.cum[mid] <= r) lo = mid
    else hi = mid
  }
  const seg = R.cum[lo + 1] - R.cum[lo]
  const f = seg > 0 ? (r - R.cum[lo]) / seg : 0
  return k * TWO + ((lo + f) / N_ARC) * TWO
}

// x of a polyline where it crosses height v (null if it doesn't).
function xAtV(poly: Pt[], v: number): number | null {
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1], b = poly[i]
    if ((a.y - v) * (b.y - v) <= 0 && a.y !== b.y) return a.x + ((v - a.y) / (b.y - a.y)) * (b.x - a.x)
  }
  return null
}
// v of a polyline at x, clamped to its ends.
function vAtX(poly: Pt[], x: number): number {
  let best = poly[0], bestD = Infinity
  for (let i = 1; i < poly.length; i++) {
    const a = poly[i - 1], b = poly[i]
    if ((a.x - x) * (b.x - x) <= 0 && a.x !== b.x) return a.y + ((x - a.x) / (b.x - a.x)) * (b.y - a.y)
  }
  for (const p of poly) { const d = Math.abs(p.x - x); if (d < bestD) { bestD = d; best = p } }
  return best.y
}

// ---- Torso piece mapping -------------------------------------------------------
interface ColAnchor { poly: Pt[]; theta: number; vmin: number; vmax: number; dir: number }
interface Row { y: number; R: ArcRing; act: { u: number; theta: number; dir: number }[]; f: number; pair: boolean }

export type PieceMap = (u: number, v: number) => V3

function pinPoints(piece: Piece, a: BodyAnchor): Pt[] {
  if (a.to) return edgePolyline(piece, a.from, a.to)
  const anchor = piece.anchors.find((x) => x.name === a.from)
  const p = anchor?.p ?? piece.points[a.from]
  return p ? [p] : []
}
function endPoint(piece: Piece, name: string): Pt | undefined {
  return piece.anchors.find((x) => x.name === name)?.p ?? piece.points[name]
}

export function torsoMap(piece: Piece, anchors: BodyAnchor[], body: BodyFrame): PieceMap {
  const mine = anchors.filter((a) => a.piece === piece.meta.id)
  const fold = piece.meta.fold !== null
  // Vertical placement from horizontal-line anchors.
  const vy: { v: number; y: number }[] = []
  for (const a of mine) {
    const y = lineHeight(body, a.line)
    if (y === null) continue
    const p1 = endPoint(piece, a.from), p2 = a.to ? endPoint(piece, a.to) : p1
    if (p1 && p2) vy.push({ v: (p1.y + p2.y) / 2, y })
  }
  vy.sort((a, b) => a.v - b.v)
  const outline = outlinePolygon(piece)
  const bb = bounds(outline)
  const vToY = (v: number): number => {
    if (!vy.length) return body.hpsY - (v - bb.minY)
    if (v <= vy[0].v || vy.length === 1) return vy[0].y - (v - vy[0].v)
    for (let i = 1; i < vy.length; i++)
      if (v <= vy[i].v) return vy[i - 1].y + ((v - vy[i - 1].v) / (vy[i].v - vy[i - 1].v)) * (vy[i].y - vy[i - 1].y)
    const last = vy[vy.length - 1]
    return last.y - (v - last.v)
  }
  // Around-the-body placement from vertical-line anchors.
  const cols: ColAnchor[] = []
  for (const a of mine) {
    const theta = LINE_ANGLE[a.line]
    if (theta === undefined) continue
    let poly = pinPoints(piece, a)
    if (poly.length === 1) poly = [{ x: poly[0].x, y: bb.minY - 1000 }, { x: poly[0].x, y: bb.maxY + 1000 }]
    if (!poly.length) continue
    const vs = poly.map((p) => p.y)
    cols.push({ poly, theta, vmin: Math.min(...vs), vmax: Math.max(...vs), dir: a.line === 'CB' ? -1 : 1 })
  }
  // Two vertical anchors at different angles set the wrap direction (e.g. CF -> CB one-piece bodice).
  if (cols.length >= 2) {
    const s = [...cols].sort((a, b) => xMean(a.poly) - xMean(b.poly))
    const d = Math.sign(s[s.length - 1].theta - s[0].theta) || 1
    for (const c of cols) c.dir = d
  }
  const shoulder = mine.filter((a) => bodyLineInfo(a.line).kind === 'shoulder').map((a) => pinPoints(piece, a)).find((p) => p.length > 1)

  // Rows
  const rows: Row[] = []
  const v0 = bb.minY - 40, v1 = bb.maxY + 40
  for (let v = v0; v <= v1 + ROW_STEP; v += ROW_STEP) {
    const y = vToY(v)
    const R = arcRing(bodyRingAt(body, y))
    let act = cols.filter((c) => v >= c.vmin && v <= c.vmax).map((c) => ({ u: Math.abs(xAtV(c.poly, v) ?? 0), theta: c.theta, dir: c.dir }))
    if (!act.length && cols.length) {
      const near = [...cols].sort((a, b) => distRange(a, v) - distRange(b, v))[0]
      const end = v < near.vmin ? near.poly.reduce((m, p) => (p.y < m.y ? p : m)) : near.poly.reduce((m, p) => (p.y > m.y ? p : m))
      act = [{ u: Math.abs(end.x), theta: near.theta, dir: near.dir }]
    }
    act.sort((a, b) => a.u - b.u)
    let f = 1
    for (let i = 1; i < act.length; i++) {
      const du = Math.abs(act[i].u - act[i - 1].u)
      const da = Math.abs(arcOf(R, act[i].theta) - arcOf(R, act[i - 1].theta))
      if (da > 1) f = Math.max(f, du / da)
    }
    rows.push({ y, R, act, f, pair: act.length >= 2 })
  }
  const pairRows = rows.map((r, i) => (r.pair ? i : -1)).filter((i) => i >= 0)
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].pair || !pairRows.length) continue
    const j = pairRows.reduce((m, k) => (Math.abs(k - i) < Math.abs(m - i) ? k : m))
    const d = Math.abs(j - i) * ROW_STEP
    rows[i].f = 1 + (rows[j].f - 1) * Math.max(0, 1 - d / EASE_FADE)
  }

  const placeRow = (row: Row, u: number, v: number): V3 => {
    const au = Math.abs(u)
    const { R, act } = row
    let a: number
    if (!act.length) a = au
    else if (act.length === 1) a = arcOf(R, act[0].theta) + (act[0].dir * (au - act[0].u)) / row.f
    else {
      let i = 1
      while (i < act.length - 1 && au > act[i].u) i++
      const A = act[i - 1], B = act[i]
      const aA = arcOf(R, A.theta), aB = arcOf(R, B.theta)
      if (au < A.u) a = aA + (Math.sign(aB - aA) * (au - A.u)) / row.f
      else if (au > B.u) a = aB + (Math.sign(aB - aA) * (au - B.u)) / row.f
      else a = aA + ((au - A.u) / Math.max(B.u - A.u, 1e-6)) * (aB - aA)
    }
    let theta = thetaOf(R, a)
    if (shoulder) {
      const seamV = vAtX(shoulder, au)
      const w = smooth(Math.min(Math.max((v - seamV) / SHOULDER_BLEND, 0), 1))
      theta = Math.PI / 2 + (theta - Math.PI / 2) * w
    }
    const x = row.f * R.rx * Math.sin(theta)
    const z = row.f * R.rz * Math.cos(theta)
    return [fold && u < 0 ? -x : x, row.y, z]
  }

  return (u: number, v: number): V3 => {
    const fi = Math.min(Math.max((v - v0) / ROW_STEP, 0), rows.length - 1.001)
    const i = Math.floor(fi), t = fi - i
    const a = placeRow(rows[i], u, v), b = placeRow(rows[i + 1], u, v)
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
  }
}

const smooth = (w: number) => w * w * (3 - 2 * w)
const xMean = (p: Pt[]) => p.reduce((s, q) => s + q.x, 0) / p.length
const distRange = (c: ColAnchor, v: number) => (v < c.vmin ? c.vmin - v : v > c.vmax ? v - c.vmax : 0)

// ---- Mesh building -------------------------------------------------------------------

function gridMesh(poly: Pt[], step: number, map: (u: number, v: number) => V3) {
  const b = bounds(poly)
  const minX = b.minX - 4, minY = b.minY - 4, maxX = b.maxX + 4, maxY = b.maxY + 4
  const nx = Math.max(2, Math.ceil((maxX - minX) / step) + 1)
  const ny = Math.max(2, Math.ceil((maxY - minY) / step) + 1)
  const pos = new Float32Array(nx * ny * 3)
  const uv = new Float32Array(nx * ny * 2)
  const inside = new Uint8Array(nx * ny)
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const u = minX + ((maxX - minX) * i) / (nx - 1)
      const v = minY + ((maxY - minY) * j) / (ny - 1)
      const k = j * nx + i
      const p = map(u, v)
      pos[k * 3] = p[0]; pos[k * 3 + 1] = p[1]; pos[k * 3 + 2] = p[2]
      uv[k * 2] = i / (nx - 1); uv[k * 2 + 1] = 1 - j / (ny - 1)
      inside[k] = pointInPolygon({ x: u, y: v }, poly) ? 1 : 0
    }
  const idx: number[] = []
  for (let j = 0; j < ny - 1; j++)
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b2 = a + 1, c = a + nx, d = c + 1
      if (!(inside[a] | inside[b2] | inside[c] | inside[d])) continue
      idx.push(a, c, b2, b2, c, d)
    }
  return { positions: pos, uvs: uv, indices: new Uint32Array(idx), box: { minX, minY, maxX, maxY } }
}

const mirrorPts = (pts: Pt[], fx: number) => pts.map((p) => ({ x: 2 * fx - p.x, y: p.y }))

// Full outline of a folded piece: the half plus its mirror image across the fold line.
function unfold(piece: Piece): { poly: Pt[]; foldX: number | null } {
  const half = outlinePolygon(piece)
  if (!piece.meta.fold) return { poly: half, foldX: null }
  const a = piece.anchors.find((x) => x.name === piece.meta.fold![0])?.p
  const fx = a ? a.x : 0
  // Walk the outline starting after the fold edge so the two halves join cleanly.
  const edge = edgePolyline(piece, piece.meta.fold[1], piece.meta.fold[0]) // the rest of the outline, fold end -> fold start
  if (edge.length < 2) return { poly: half, foldX: fx }
  return { poly: [...edge, ...mirrorPts(edge, fx).reverse()], foldX: fx }
}

export function warpPieces(body: BodyFrame, pieces: Map<string, Piece>, anchors: BodyAnchor[], seams: Seam[], highlights: Highlight[]): WarpResult {
  const panels: PanelData[] = []
  const tubes: WarpResult['tubes'] = []
  const maps = new Map<string, PieceMap>()

  // Torso pieces: everything with a vertical anchor.
  for (const piece of pieces.values()) {
    if (!anchors.some((a) => a.piece === piece.meta.id && LINE_ANGLE[a.line] !== undefined)) continue
    const map = torsoMap(piece, anchors, body)
    maps.set(piece.meta.id, map)
    const { poly, foldX } = unfold(piece)
    const fx = foldX ?? 0
    const local = (u: number, v: number) => map(u - fx, v)
    const mesh = gridMesh(poly, 8, local)
    const dup = (pts: Pt[]) => (foldX === null ? [pts] : [pts, mirrorPts(pts, fx)])
    const hl = highlights.filter((h) => h.piece === piece.meta.id)
    panels.push({
      id: piece.meta.id, label: piece.meta.label, side: 1, ...mesh, poly, foldX,
      lines: piece.lines.flatMap((l) => dup(l.pts)),
      highlights: hl.flatMap((h) => dup(edgePolyline(piece, h.from, h.to)).map((pts) => ({ kind: h.kind, pts }))),
      notches: piece.notches.flatMap((n) => dup([n])).flat(),
    })
    for (const h of hl) {
      if (h.kind === 'hem') continue
      const pts = edgePolyline(piece, h.from, h.to)
      tubes.push({ kind: h.kind, pts: pts.map((p) => local(p.x, p.y)) })
      if (foldX !== null) tubes.push({ kind: h.kind, pts: pts.map((p) => local(2 * fx - p.x, p.y)) })
    }
  }

  // Sleeves: pieces whose edges are seamed to a torso piece.
  let cap: WarpResult['cap'] = null
  for (const piece of pieces.values()) {
    if (maps.has(piece.meta.id)) continue
    const result = warpSleeve(piece, pieces, maps, seams, body, highlights)
    if (!result) continue
    panels.push(...result.panels)
    cap = result.cap
  }
  return { panels, tubes, cap }
}

// ---- Sleeves -----------------------------------------------------------------------

function warpSleeve(piece: Piece, pieces: Map<string, Piece>, maps: Map<string, PieceMap>, seams: Seam[], body: BodyFrame, highlights: Highlight[]) {
  const id = piece.meta.id
  // Cap: sleeve edges sewn to torso edges. Each gets the torso edge's 3D line as its target.
  const capParts: { pts: Pt[]; target: V3[]; flat: number }[] = []
  for (const s of seams) {
    const [mine, other, flip] = s.a.piece === id && maps.has(s.b.piece) ? [s.a, s.b, s.flip]
      : s.b.piece === id && maps.has(s.a.piece) ? [s.b, s.a, s.flip] : [null, null, false]
    if (!mine || !other) continue
    const map = maps.get(other.piece)!
    const otherPiece = pieces.get(other.piece)!
    const fx = otherPiece.meta.fold ? (otherPiece.anchors.find((x) => x.name === otherPiece.meta.fold![0])?.p.x ?? 0) : 0
    const flatEdge = edgePolyline(otherPiece, other.from, other.to)
    let target = flatEdge.map((p) => map(p.x - fx, p.y))
    if (flip) target = target.reverse()
    capParts.push({ pts: edgePolyline(piece, mine.from, mine.to), target, flat: polylineLength(flatEdge) })
  }
  // Underarm seam: both edges on this piece.
  const under = seams.find((s) => s.a.piece === id && s.b.piece === id)
  if (!capParts.length || !under) return null
  let left = edgePolyline(piece, under.a.from, under.a.to)
  let right = edgePolyline(piece, under.b.from, under.b.to)
  if (xMean(left) > xMean(right)) [left, right] = [right, left]
  const topOf = (p: Pt[]) => p.reduce((m, q) => (q.y < m.y ? q : m))
  const botOf = (p: Pt[]) => p.reduce((m, q) => (q.y > m.y ? q : m))
  const vB = (topOf(left).y + topOf(right).y) / 2
  const vW = (botOf(left).y + botOf(right).y) / 2
  const widthAt = (v: number) => (xAtV(right, v) ?? botOf(right).x) - (xAtV(left, v) ?? botOf(left).x)

  // Cap samples, sorted by x, each with its 3D target.
  const samples: { x: number; y: number; t: V3 }[] = []
  let capLength = 0, armholeLength = 0, armhole3d = 0
  for (const c of capParts) {
    capLength += polylineLength(c.pts)
    armholeLength += c.flat
    armhole3d += polyLen3(c.target)
    for (let k = 0; k <= 80; k++) {
      const f = k / 80
      const p = alongPolyline(c.pts, f)
      samples.push({ x: p.x, y: p.y, t: along3(c.target, f) })
    }
  }
  samples.sort((a, b) => a.x - b.x)
  const capAt = (x: number) => {
    if (x <= samples[0].x) return samples[0]
    for (let i = 1; i < samples.length; i++)
      if (x <= samples[i].x) {
        const a = samples[i - 1], b = samples[i], t = b.x > a.x ? (x - a.x) / (b.x - a.x) : 0
        return { x, y: a.y + (b.y - a.y) * t, t: lerp3(a.t, b.t, t) }
      }
    return samples[samples.length - 1]
  }

  const arm = body.arms.find((a) => a.root[0] > 0)!
  const root = arm.root, dir = norm(arm.dir)
  const armR = arm.profile[2][0], wristBodyR = arm.profile[5][0]
  const U = lerp3(capAt(xAtV(left, vB) ?? topOf(left).x).t, capAt(xAtV(right, vB) ?? topOf(right).x).t, 0.5)
  const tU = dot(sub(U, root), dir)
  const dB = Math.max(tU + 10, 40)
  let n1 = sub(sub(U, root), scale(dir, tU))
  n1 = norm(len(n1) > 1 ? n1 : [-1, 0, 0])
  let n2 = norm(cross(dir, n1))
  if (n2[2] > 0) n2 = scale(n2, -1)
  const rB = Math.max(widthAt(vB) / (2 * Math.PI), armR + GAP)
  const rW = Math.max(widthAt(vW) / (2 * Math.PI), wristBodyR + GAP)
  const Cb = add(root, scale(dir, dB))
  const Cw = add(Cb, scale(dir, vW - vB))
  const ring = (c: V3, r: number, s: number): V3 => {
    const phi = 2 * Math.PI * s
    return add(c, add(scale(n1, r * Math.cos(phi)), scale(n2, r * Math.sin(phi))))
  }
  const map = (u: number, v: number): V3 => {
    const lx = xAtV(left, Math.min(Math.max(v, vB), vW)) ?? topOf(left).x
    const rx = xAtV(right, Math.min(Math.max(v, vB), vW)) ?? topOf(right).x
    const s = Math.min(Math.max((u - lx) / Math.max(rx - lx, 1e-6), 0), 1)
    const bl = xAtV(left, vB) ?? topOf(left).x, br = xAtV(right, vB) ?? topOf(right).x
    const c = capAt(bl + (br - bl) * s)
    const B = ring(Cb, rB, s)
    let P: V3
    if (v <= vB) {
      const t = Math.min(Math.max((v - c.y) / Math.max(vB - c.y, 1e-6), 0), 1)
      P = lerp3(c.t, B, smooth(t))
      // keep the cap outside the arm
      const ta = dot(sub(P, root), dir)
      if (ta > 0) {
        const perp = sub(sub(P, root), scale(dir, ta))
        const r = len(perp), rmin = armR + GAP
        if (r < rmin && r > 1e-6) P = add(add(root, scale(dir, ta)), scale(perp, rmin / r))
      }
    } else {
      const t = (v - vB) / Math.max(vW - vB, 1e-6)
      P = lerp3(B, ring(Cw, rW, s), t)
    }
    return P
  }
  const poly = outlinePolygon(piece)
  const mesh = gridMesh(poly, 6, map)
  const hl = highlights.filter((h) => h.piece === id).map((h) => ({ kind: h.kind, pts: edgePolyline(piece, h.from, h.to) }))
  const base = { id, label: piece.meta.label, poly, foldX: null, lines: piece.lines.map((l) => l.pts), highlights: hl, notches: piece.notches }
  const mirrored = new Float32Array(mesh.positions)
  for (let i = 0; i < mirrored.length; i += 3) mirrored[i] = -mirrored[i]
  return {
    panels: [
      { ...base, ...mesh, side: 1 as const },
      { ...base, ...mesh, positions: mirrored, side: -1 as const },
    ],
    cap: { capLength, armholeLength, armhole3d },
  }
}

// ---- tiny vector helpers ----
const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const scale = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s]
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
const len = (a: V3) => Math.hypot(a[0], a[1], a[2])
const norm = (a: V3): V3 => scale(a, 1 / (len(a) || 1))
const lerp3 = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
function polyLen3(p: V3[]): number { let L = 0; for (let i = 1; i < p.length; i++) L += len(sub(p[i], p[i - 1])); return L }
function along3(p: V3[], f: number): V3 {
  const total = polyLen3(p)
  let target = f * total
  for (let i = 1; i < p.length; i++) {
    const d = len(sub(p[i], p[i - 1]))
    if (target <= d || i === p.length - 1) return lerp3(p[i - 1], p[i], d > 0 ? Math.min(target / d, 1) : 0)
    target -= d
  }
  return p[0]
}
