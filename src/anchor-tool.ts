// Body anchors: pin a pattern edge (or a single point) to a line on the mannequin.
// Vertical lines (CF, CB, Side) decide where a piece wraps around the body, horizontal lines
// (Chest, Waist ...) decide heights, Shoulder closes the piece over the shoulder. The 3D warp places
// each piece by its anchors and fills in by arc length between them. Uses the Seams tool's picks.
import type { Project } from './project'
import type { Piece, Pt } from './pieces'
import { alongPolyline, edgePolyline } from './pieces'
import type { BodyAnchor, BodyLine } from './seams'
import { BODY_LINES, bodyLineInfo, newId } from './seams'
import type { SeamTool } from './seam-tool'
import { edgeLabel } from './seam-tool'
import type { Editor } from './editor'
import { svgEl } from './editor'
import type { DesignEntry } from './designs'

export interface AnchorToolHost {
  project: () => Project
  design: () => DesignEntry | undefined
  changed: () => void
  status: (text: string) => void
}

export class AnchorTool {
  private pieces = new Map<string, Piece>()

  constructor(private seams: SeamTool, private editor: Editor, private host: AnchorToolHost,
    private bar: HTMLElement, private select: HTMLSelectElement, private list: HTMLElement) {
    select.replaceChildren(...BODY_LINES.map((l) => new Option(l.label, l.id)))
    seams.extraLayers = (layer, toRoot, px) => this.draw(layer, toRoot, px)
    seams.onPendingChange = () => this.syncBar()
    this.syncBar()
  }

  anchors(): BodyAnchor[] {
    return this.host.project().anchors ?? this.host.design()?.anchors ?? []
  }
  private own(): BodyAnchor[] {
    const p = this.host.project()
    if (!p.anchors) p.anchors = structuredClone(this.host.design()?.anchors ?? [])
    return p.anchors
  }

  setPieces(pieces: Map<string, Piece>): void {
    this.pieces = pieces
    this.renderList()
  }

  syncBar(): void {
    const picked = this.seams.pending ? 'edge ' + edgeLabel(this.pieces, this.seams.pending)
      : this.seams.pendingPoint ? 'point ' + (this.pieces.get(this.seams.pendingPoint.piece)?.meta.label ?? '') + ' ' + this.seams.pendingPoint.name : ''
    const out = this.bar.querySelector('output')
    if (out) out.textContent = picked ? 'Picked ' + picked : 'Pick an edge (or a point) with the Seams tool'
    this.bar.querySelector<HTMLButtonElement>('#pin-btn')!.disabled = !picked
  }

  pin(): void {
    const line = this.select.value as BodyLine
    const e = this.seams.pending, pt = this.seams.pendingPoint
    if (!e && !pt) return
    this.editor.pushUndo()
    const a: BodyAnchor = e ? { id: newId('pin'), piece: e.piece, from: e.from, to: e.to, line } : { id: newId('pin'), piece: pt!.piece, from: pt!.name, line }
    this.own().push(a)
    this.host.status('Pinned ' + (e ? edgeLabel(this.pieces, e) : pt!.name) + ' → ' + bodyLineInfo(line).label)
    this.seams.cancel()
    this.host.changed()
    this.renderList()
  }

  private draw(layer: SVGGElement, toRoot: (piece: string, pts: Pt[]) => Pt[], px: number): void {
    if (!this.seams.show) return
    for (const a of this.anchors()) {
      const piece = this.pieces.get(a.piece)
      if (!piece) continue
      const at = (n: string) => piece.anchors.find((x) => x.name === n)?.p ?? piece.points[n]
      // Horizontal lines only use the height of the two end points: draw the straight line between them.
      const local = (!a.to ? [at(a.from)]
        : bodyLineInfo(a.line).kind === 'horizontal' ? [at(a.from), at(a.to)]
        : edgePolyline(piece, a.from, a.to)).filter(Boolean) as Pt[]
      const pts = toRoot(a.piece, local)
      if (!pts.length) continue
      const g = svgEl('g', { class: 'anchor-pin' })
      if (pts.length > 1) g.append(svgEl('polyline', { class: 'anchor-bar', points: pts.map((p) => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' ') }))
      const m = pts.length > 1 ? alongPolyline(pts, 0.5) : pts[0]
      // pin icon: a head and a needle, pointing at the edge
      g.append(svgEl('line', { class: 'pin-needle', x1: m.x, y1: m.y, x2: m.x + 8 * px, y2: m.y - 12 * px }))
      g.append(svgEl('circle', { class: 'pin-head', cx: m.x + 8 * px, cy: m.y - 12 * px, r: 4 * px }))
      const t = svgEl('text', { class: 'pin-label', x: m.x + 14 * px, y: m.y - 12 * px, style: 'font-size:' + (11 * px).toFixed(2) + 'px' })
      t.textContent = '→ ' + bodyLineInfo(a.line).label
      g.append(t)
      layer.append(g)
    }
  }

  renderList(): void {
    const list = this.anchors()
    this.list.replaceChildren()
    list.forEach((a, i) => {
      const li = document.createElement('li')
      const sw = document.createElement('span')
      sw.className = 'swatch pin'
      const label = document.createElement('span')
      label.textContent = (this.pieces.get(a.piece)?.meta.label ?? a.piece) + ' ' + a.from + (a.to ? '→' + a.to : '') + ' → ' + bodyLineInfo(a.line).label
      const del = document.createElement('button')
      del.type = 'button'
      del.textContent = 'Unpin'
      del.setAttribute('aria-label', 'Unpin ' + label.textContent)
      del.addEventListener('click', () => { this.editor.pushUndo(); this.own().splice(i, 1); this.host.changed(); this.renderList() })
      li.append(sw, label, del)
      this.list.append(li)
    })
  }

  resetToDefaults(): void {
    this.editor.pushUndo()
    this.host.project().anchors = null
    this.host.changed()
    this.renderList()
  }
}
