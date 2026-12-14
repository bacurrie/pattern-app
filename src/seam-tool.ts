// Seams tool: say which edges sew together, and see it on the flat pattern.
// Click a segment of a piece outline to pick an edge (Shift-click neighbouring segments to extend it),
// then click an edge on another piece (or the same piece) to sew them. Each seam gets a colour on both edges,
// dashed connectors from start to start, middle to middle and end to end, and a label with both
// lengths and the difference. Edges are stored by FreeSewing point names in project.seams.
import type { Project } from './project'
import type { Piece, Pt } from './pieces'
import { alongPolyline, edgePolyline, polylineLength } from './pieces'
import type { Edge, Seam } from './seams'
import { newId } from './seams'
import type { Editor } from './editor'
import { nearestSegment, svgEl } from './editor'
import type { PatternView } from './pattern-view'
import type { DesignEntry } from './designs'

const PALETTE = ['#ff9f5a', '#7cf2c4', '#c9a0ff', '#ffd479', '#ff7aa8', '#7fd1ff', '#b8f27c', '#ffb3e6']

export interface SeamToolHost {
  project: () => Project
  design: () => DesignEntry | undefined
  changed: () => void
  status: (text: string) => void
}

export class SeamTool {
  show = true
  pending: Edge | null = null
  pointMode = false // pick single points (for pinning to the body) instead of edges
  pendingPoint: { piece: string; name: string } | null = null
  onPendingChange: (() => void) | null = null
  private pieces = new Map<string, Piece>()

  constructor(private editor: Editor, private view: PatternView, private host: SeamToolHost, private list: HTMLElement) {
    editor.pieceClick = (piece, pt, e) => this.onPieceClick(piece, pt, e)
    editor.extraDecorate = (svg, parts) => this.draw(svg, parts)
  }

  seams(): Seam[] {
    return this.host.project().seams ?? this.host.design()?.seams ?? []
  }
  // Copy the design defaults into the project the first time something changes.
  private ownSeams(): Seam[] {
    const p = this.host.project()
    if (!p.seams) p.seams = structuredClone(this.host.design()?.seams ?? [])
    return p.seams
  }

  setPieces(pieces: Map<string, Piece>): void {
    this.pieces = pieces
    this.renderList()
  }

  cancel(): void {
    this.pending = null
    this.pendingPoint = null
    this.onPendingChange?.()
    this.editor.redecorate()
    this.renderList()
  }

  private onPieceClick(pieceId: string, pt: Pt, e: PointerEvent): boolean {
    const piece = this.pieces.get(pieceId)
    if (!piece) return false
    const tol = (e.pointerType === 'touch' ? 16 : 8) / this.view.pxPerMm()
    if (this.pointMode || e.altKey) {
      const a = piece.anchors.reduce((m, q) => (Math.hypot(q.p.x - pt.x, q.p.y - pt.y) < Math.hypot(m.p.x - pt.x, m.p.y - pt.y) ? q : m))
      if (Math.hypot(a.p.x - pt.x, a.p.y - pt.y) > tol * 2) { this.host.status('Click closer to a corner point'); return true }
      this.pending = null
      this.pendingPoint = { piece: pieceId, name: a.name }
      this.host.status('Point: ' + piece.meta.label + ' ' + a.name + '. Choose a body line and press Pin.')
      this.onPendingChange?.()
      this.editor.redecorate()
      return true
    }
    this.pendingPoint = null
    const near = nearestSegment(piece, pt)
    if (near.d > tol) {
      this.host.status('Click on an edge of the outline to pick it')
      return true
    }
    const n = piece.anchors.length
    const seg: Edge = { piece: pieceId, from: piece.anchors[near.seg].name, to: piece.anchors[(near.seg + 1) % n].name }
    if (this.pending && e.shiftKey && this.pending.piece === pieceId) {
      // extend the pending edge with a neighbouring segment
      if (seg.from === this.pending.to) this.pending.to = seg.to
      else if (seg.to === this.pending.from) this.pending.from = seg.from
      else { this.host.status('Shift-click a segment next to the picked edge to extend it'); return true }
      this.host.status('Edge: ' + edgeLabel(this.pieces, this.pending) + '. Shift-click to extend, or click the edge it sews to.')
    } else if (!this.pending) {
      this.pending = seg
      this.host.status('Edge: ' + edgeLabel(this.pieces, seg) + '. Shift-click to extend, then click the edge it sews to (Esc cancels).')
    } else {
      this.editor.pushUndo()
      const s: Seam = { id: newId('seam'), a: this.pending, b: seg, flip: false }
      // Pick the direction that makes the connectors shortest.
      s.flip = connectorLength(this.pieces, { ...s, flip: true }) < connectorLength(this.pieces, s)
      this.ownSeams().push(s)
      this.pending = null
      this.host.status('Sewn: ' + edgeLabel(this.pieces, s.a) + ' ↔ ' + edgeLabel(this.pieces, s.b))
      this.host.changed()
    }
    this.onPendingChange?.()
    this.editor.redecorate()
    this.renderList()
    return true
  }

  // ---- 2D overlay ------------------------------------------------------------------
  private draw(svg: SVGSVGElement, parts: Map<string, SVGGElement>): void {
    svg.querySelectorAll('.seam-layer').forEach((el) => el.remove())
    const layer = svgEl('g', { class: 'seam-layer' })
    svg.append(layer)
    const toRoot = (pieceId: string, pts: Pt[]): Pt[] => {
      const g = parts.get(pieceId)
      const m1 = g?.getScreenCTM(), m0 = layer.getScreenCTM()
      if (!g || !m1 || !m0) return []
      const m = m0.inverse().multiply(m1)
      return pts.map((p) => { const q = new DOMPoint(p.x, p.y).matrixTransform(m); return { x: q.x, y: q.y } })
    }
    const px = 1 / this.view.pxPerMm()
    const warn = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--seam-warn-mm')) || 3
    const extra = this.extraLayers
    if (this.show) {
      this.seams().forEach((s, i) => {
        const color = PALETTE[i % PALETTE.length]
        const pa = this.pieces.get(s.a.piece), pb = this.pieces.get(s.b.piece)
        if (!pa || !pb) return
        const a = toRoot(s.a.piece, edgePolyline(pa, s.a.from, s.a.to))
        let b = toRoot(s.b.piece, edgePolyline(pb, s.b.from, s.b.to))
        if (a.length < 2 || b.length < 2) return
        const la = polylineLength(a), lb = polylineLength(b)
        if (s.flip) b = [...b].reverse()
        const g = svgEl('g', { class: 'seam', style: 'color:' + color })
        g.append(svgEl('polyline', { class: 'seam-edge', points: ptsAttr(a) }), svgEl('polyline', { class: 'seam-edge', points: ptsAttr(b) }))
        for (const f of [0, 0.5, 1]) {
          const p = alongPolyline(a, f), q = alongPolyline(b, f)
          g.append(svgEl('line', { class: 'seam-link' + (f === 0.5 ? ' mid' : ''), x1: p.x, y1: p.y, x2: q.x, y2: q.y }))
        }
        g.append(svgEl('circle', { class: 'seam-start', cx: a[0].x, cy: a[0].y, r: 3 * px }), svgEl('circle', { class: 'seam-start', cx: b[0].x, cy: b[0].y, r: 3 * px }))
        const ma = alongPolyline(a, 0.5), mb = alongPolyline(b, 0.5)
        const d = la - lb
        const text = svgEl('text', { class: 'seam-label' + (Math.abs(d) > warn ? ' warn' : ''), x: (ma.x + mb.x) / 2, y: (ma.y + mb.y) / 2, style: 'font-size:' + (11 * px).toFixed(2) + 'px' })
        text.textContent = la.toFixed(1) + ' / ' + lb.toFixed(1) + ' mm (Δ ' + (d >= 0 ? '+' : '−') + Math.abs(d).toFixed(1) + ')'
        g.append(text)
        layer.append(g)
      })
    }
    extra?.(layer, toRoot, px)
    if (this.pending && this.pieces.has(this.pending.piece)) {
      const pts = toRoot(this.pending.piece, edgePolyline(this.pieces.get(this.pending.piece)!, this.pending.from, this.pending.to))
      layer.append(svgEl('polyline', { class: 'seam-pending', points: ptsAttr(pts) }))
    }
  }
  extraLayers: ((layer: SVGGElement, toRoot: (piece: string, pts: Pt[]) => Pt[], px: number) => void) | null = null

  // ---- List in the controls panel -----------------------------------------------------
  renderList(): void {
    const seams = this.seams()
    this.list.replaceChildren()
    seams.forEach((s, i) => {
      const L = seamLengthsOf(this.pieces, s)
      const row = document.createElement('li')
      const sw = document.createElement('span')
      sw.className = 'swatch'
      sw.style.background = PALETTE[i % PALETTE.length]
      const label = document.createElement('span')
      label.textContent = edgeLabel(this.pieces, s.a) + ' ↔ ' + edgeLabel(this.pieces, s.b) + (s.flip ? ' (flipped)' : '') +
        ': ' + L.a.toFixed(1) + ' / ' + L.b.toFixed(1) + ' mm'
      const flip = button('Flip', 'Flip the direction of ' + label.textContent, () => { this.editor.pushUndo(); this.ownSeams()[i].flip = !this.ownSeams()[i].flip; this.host.changed(); this.renderList() })
      const del = button('Unlink', 'Unlink ' + label.textContent, () => { this.editor.pushUndo(); this.ownSeams().splice(i, 1); this.host.changed(); this.renderList() })
      row.append(sw, label, flip, del)
      this.list.append(row)
    })
    if (!seams.length) this.list.append(Object.assign(document.createElement('li'), { textContent: 'No seams yet. Use the Seams tool (S) on the pattern.' }))
  }

  resetToDefaults(): void {
    this.editor.pushUndo()
    this.host.project().seams = null
    this.host.changed()
    this.renderList()
  }
}

function button(text: string, aria: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = text
  b.setAttribute('aria-label', aria)
  b.addEventListener('click', onClick)
  return b
}

const ptsAttr = (pts: Pt[]) => pts.map((p) => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' ')

export function edgeLabel(pieces: Map<string, Piece>, e: Edge): string {
  return (pieces.get(e.piece)?.meta.label ?? e.piece) + ' ' + e.from + '→' + e.to
}

function seamLengthsOf(pieces: Map<string, Piece>, s: Seam) {
  const len = (e: Edge) => { const p = pieces.get(e.piece); return p ? polylineLength(edgePolyline(p, e.from, e.to)) : 0 }
  return { a: len(s.a), b: len(s.b) }
}

function connectorLength(pieces: Map<string, Piece>, s: Seam): number {
  const pa = pieces.get(s.a.piece), pb = pieces.get(s.b.piece)
  if (!pa || !pb) return 0
  const a = edgePolyline(pa, s.a.from, s.a.to)
  let b = edgePolyline(pb, s.b.from, s.b.to)
  if (s.flip) b = [...b].reverse()
  if (!a.length || !b.length) return 0
  // Compare shapes in their own piece frames: how far the start and end tangents disagree.
  const dirA = { x: a[a.length - 1].x - a[0].x, y: a[a.length - 1].y - a[0].y }
  const dirB = { x: b[b.length - 1].x - b[0].x, y: b[b.length - 1].y - b[0].y }
  return -(dirA.x * dirB.x + dirA.y * dirB.y)
}
