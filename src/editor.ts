// Direct editing on the flat pattern, in the spirit of Illustrator's selection tools.
//   Move tool (V):   drag a piece to reposition it on the sheet (layout only).
//   Direct tool (A): click a piece to show its anchors and bezier handles. Drag an anchor, a handle
//                    or a segment to reshape. Shift-click adds to the selection.
//   Keys: arrows nudge 1 mm (Shift: 10 mm), [ and ] step through anchors, Escape deselects,
//   Ctrl/Cmd+Z undo, Shift+Ctrl/Cmd+Z or Ctrl+Y redo.
// Edits are stored as offsets (mm) keyed by FreeSewing point names in project.edits, and the
// sheet position in project.layout, so they re-apply after any measurement or option change.
import type { Project } from './project'
import type { Piece, PieceEdits, Pt } from './pieces'
import { hasEdits, segPoint, svgPathData } from './pieces'
import type { PatternView } from './pattern-view'

export type Tool = 'move' | 'direct' | 'seams'
const SVG_NS = 'http://www.w3.org/2000/svg'

type Target =
  | { kind: 'piece'; piece: string }
  | { kind: 'anchor'; piece: string; name: string }
  | { kind: 'handle'; piece: string; key: string }
  | { kind: 'segment'; piece: string; seg: number }

interface Drag { target: Target; start: Pt; frame: string; snapshot: string; moved: boolean; base: Record<string, Pt> }

export interface EditorHost {
  project: () => Project
  changed: () => void // edits or layout changed: redraw
  status: (text: string) => void
}

export class Editor {
  tool: Tool = 'move'
  selectedPiece: string | null = null
  selectedAnchors = new Set<string>()
  private pieces = new Map<string, Piece>()
  private undoStack: string[] = []
  private redoStack: string[] = []
  private drag: Drag | null = null
  private coarse = false // last pointer was touch: bigger targets
  extraDecorate: ((svg: SVGSVGElement, partGroups: Map<string, SVGGElement>) => void) | null = null
  pieceClick: ((piece: string, partPoint: Pt, e: PointerEvent) => boolean) | null = null // seams tool hook

  constructor(private view: PatternView, private host: EditorHost) {
    view.keyHook = (e) => this.onKey(e)
    view.onView = () => this.redecorate()
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !isTyping(e)) {
        e.preventDefault()
        if (e.shiftKey) this.redo()
        else this.undo()
      } else if (e.ctrlKey && e.key.toLowerCase() === 'y' && !isTyping(e)) {
        e.preventDefault()
        this.redo()
      }
    })
  }

  setTool(tool: Tool): void {
    this.tool = tool
    this.selectedAnchors.clear()
    if (tool !== 'direct') this.selectedPiece = tool === 'move' ? this.selectedPiece : null
    this.redecorate()
  }

  // Called after every redraw with the fresh FreeSewing SVG already shown.
  render(pieces: Map<string, Piece>): void {
    this.pieces = pieces
    this.redecorate()
  }

  private partGroups = new Map<string, SVGGElement>()

  redecorate(): void {
    const svg = this.view.element
    if (!svg) return
    const p = this.host.project()
    this.partGroups.clear()
    for (const piece of this.pieces.values()) {
      const id = piece.meta.id
      const stack = svg.querySelector<SVGGElement>('[id="fs-stack-' + id + '"]')
      const part = svg.querySelector<SVGGElement>('[id="fs-stack-' + id + '-part-' + id + '"]')
      if (!stack || !part) continue
      this.partGroups.set(id, part)
      if (!stack.dataset.base) stack.dataset.base = stack.getAttribute('transform') ?? ''
      const off = p.layout[id] ?? { x: 0, y: 0 }
      stack.setAttribute('transform', stack.dataset.base + ' translate(' + off.x + ' ' + off.y + ')')
      // Replace FreeSewing's seam line with the editable outline.
      const fsSeam = [...part.querySelectorAll<SVGPathElement>(':scope > path.fabric')].find((el) => !el.classList.contains('sa'))
      fsSeam?.classList.add('fs-replaced')
      const edited = hasEdits(p.edits[id])
      for (const sa of part.querySelectorAll<SVGPathElement>(':scope > path.sa')) sa.classList.toggle('fs-stale', edited)
      part.querySelectorAll('.editor-layer').forEach((el) => el.remove())
      const layer = el('g', { class: 'editor-layer' })
      const outline = el('path', {
        class: 'piece-outline' + (this.selectedPiece === id ? ' selected' : '') + (edited ? ' edited' : ''),
        d: svgPathData(piece), 'data-piece': id,
      })
      outline.addEventListener('pointerdown', (e) => this.onPointerDown(e, { kind: 'piece', piece: id }, part))
      layer.append(outline)
      if (this.tool === 'direct' && this.selectedPiece === id) layer.append(this.handles(piece, part))
      part.append(layer)
    }
    this.extraDecorate?.(svg, this.partGroups)
  }

  private handles(piece: Piece, part: SVGGElement): SVGGElement {
    const g = el('g', { class: 'handles' })
    const r = (this.coarse ? 9 : 4.5) / this.view.pxPerMm()
    const n = piece.anchors.length
    piece.segs.forEach((s, i) => {
      if (s.kind !== 'curve') return
      const a = piece.anchors[i], b = piece.anchors[(i + 1) % n]
      for (const [from, h, key] of [[a.p, s.c1, a.name + '.out'], [b.p, s.c2, b.name + '.in']] as [Pt, Pt, string][]) {
        if (Math.hypot(h.x - from.x, h.y - from.y) < 0.01) continue
        g.append(el('line', { class: 'handle-line', x1: from.x, y1: from.y, x2: h.x, y2: h.y }))
        const c = el('circle', { class: 'handle', cx: h.x, cy: h.y, r: r * 0.8, tabindex: '-1' })
        c.addEventListener('pointerdown', (e) => this.onPointerDown(e, { kind: 'handle', piece: piece.meta.id, key }, part))
        g.append(c)
      }
    })
    for (const a of piece.anchors) {
      const sq = el('rect', {
        class: 'anchor' + (this.selectedAnchors.has(a.name) ? ' selected' : ''),
        x: a.p.x - r, y: a.p.y - r, width: 2 * r, height: 2 * r,
      })
      const title = el('title', {})
      title.textContent = a.name
      sq.append(title)
      sq.addEventListener('pointerdown', (e) => this.onPointerDown(e, { kind: 'anchor', piece: piece.meta.id, name: a.name }, part))
      g.append(sq)
    }
    return g
  }

  // ---- Pointer -----------------------------------------------------------------
  private onPointerDown(e: PointerEvent, target: Target, part: SVGGElement): void {
    if (e.button !== 0) return
    e.stopPropagation()
    e.preventDefault()
    this.coarse = e.pointerType === 'touch'
    const start = toPart(part, e.clientX, e.clientY)
    if (this.tool === 'seams' && target.kind === 'piece') {
      this.pieceClick?.(target.piece, start, e)
      return
    }
    if (this.tool === 'direct' && target.kind === 'piece') {
      // Clicking the stroke grabs a segment; clicking the fill just selects the piece.
      const piece = this.pieces.get(target.piece)
      if (this.selectedPiece !== target.piece) {
        this.selectedPiece = target.piece
        this.selectedAnchors.clear()
      }
      const near = piece ? nearestSegment(piece, start) : null
      const tol = (this.coarse ? 14 : 6) / this.view.pxPerMm()
      if (near && near.d < tol) target = { kind: 'segment', piece: target.piece, seg: near.seg }
      else {
        this.selectedAnchors.clear()
        this.redecorate()
        this.host.status(pieceLabel(piece) + ' selected: drag an anchor, handle or segment')
        return
      }
    }
    if (target.kind === 'anchor') {
      if (e.shiftKey) {
        if (this.selectedAnchors.has(target.name)) this.selectedAnchors.delete(target.name)
        else this.selectedAnchors.add(target.name)
      } else if (!this.selectedAnchors.has(target.name)) {
        this.selectedAnchors.clear()
        this.selectedAnchors.add(target.name)
      }
    }
    if (this.tool === 'move') this.selectedPiece = target.piece
    const p = this.host.project()
    const ed = ensure(p, target.piece)
    const base: Record<string, Pt> = {}
    for (const [k, v] of Object.entries(ed.points)) base['p:' + k] = { ...v }
    for (const [k, v] of Object.entries(ed.handles)) base['h:' + k] = { ...v }
    base['layout'] = { ...(p.layout[target.piece] ?? { x: 0, y: 0 }) }
    // Piece moves are measured on the sheet (the stack's parent), since the piece itself moves.
    // The SVG is rebuilt on every redraw, so remember the frame by selector, not by element.
    const frame = this.tool === 'move' ? '#fs-container' : '[id="fs-stack-' + target.piece + '-part-' + target.piece + '"]'
    const frameEl = this.view.element?.querySelector<SVGGraphicsElement>(frame) ?? part
    this.drag = { target, start: toPart(frameEl, e.clientX, e.clientY), frame, snapshot: this.snapshot(), moved: false, base }
    const move = (ev: PointerEvent) => this.onDragMove(ev)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (this.drag?.moved) this.pushUndo(this.drag.snapshot)
      this.drag = null
      this.redecorate()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    this.redecorate()
  }

  private onDragMove(e: PointerEvent): void {
    const d = this.drag
    if (!d) return
    const frameEl = this.view.element?.querySelector<SVGGraphicsElement>(d.frame)
    if (!frameEl) return
    const now = toPart(frameEl, e.clientX, e.clientY)
    const delta = { x: now.x - d.start.x, y: now.y - d.start.y }
    if (d.target.kind === 'piece' && this.tool === 'move') {
      const b = d.base['layout']
      this.host.project().layout[d.target.piece] = { x: b.x + delta.x, y: b.y + delta.y }
      d.moved = true
      this.host.changed()
      return
    }
    this.applyDelta(d.target, delta, d.base)
    d.moved = true
    this.host.changed()
  }

  // Apply a total delta (from the drag start) to the target.
  private applyDelta(t: Target, delta: Pt, base: Record<string, Pt>): void {
    const ed = ensure(this.host.project(), t.piece)
    const setP = (name: string) => { const b = base['p:' + name] ?? { x: 0, y: 0 }; ed.points[name] = { x: b.x + delta.x, y: b.y + delta.y } }
    const setH = (key: string) => { const b = base['h:' + key] ?? { x: 0, y: 0 }; ed.handles[key] = { x: b.x + delta.x, y: b.y + delta.y } }
    if (t.kind === 'anchor') for (const n of this.selectedAnchors) setP(n)
    else if (t.kind === 'handle') setH(t.key)
    else if (t.kind === 'segment') {
      const piece = this.pieces.get(t.piece)
      if (!piece) return
      const n = piece.anchors.length
      const a = piece.anchors[t.seg].name, b = piece.anchors[(t.seg + 1) % n].name
      if (piece.segs[t.seg].kind === 'line') { setP(a); setP(b) } else { setH(a + '.out'); setH(b + '.in') }
    }
  }

  // ---- Keyboard ---------------------------------------------------------------
  private onKey(e: KeyboardEvent): boolean {
    const step = e.shiftKey ? 10 : 1
    const dirs: Record<string, Pt> = { ArrowLeft: { x: -step, y: 0 }, ArrowRight: { x: step, y: 0 }, ArrowUp: { x: 0, y: -step }, ArrowDown: { x: 0, y: step } }
    const piece = this.selectedPiece ? this.pieces.get(this.selectedPiece) : undefined
    if (e.key === 'Escape') {
      if (!this.selectedPiece && !this.selectedAnchors.size) return false
      this.selectedAnchors.clear()
      this.selectedPiece = null
      this.redecorate()
      return true
    }
    if (dirs[e.key] && piece) {
      const d = dirs[e.key]
      const p = this.host.project()
      this.pushUndo(this.snapshot())
      if (this.tool === 'direct' && this.selectedAnchors.size) {
        const ed = ensure(p, piece.meta.id)
        for (const n of this.selectedAnchors) {
          const b = ed.points[n] ?? { x: 0, y: 0 }
          ed.points[n] = { x: b.x + d.x, y: b.y + d.y }
        }
      } else if (this.tool === 'move') {
        const cur = p.layout[piece.meta.id] ?? { x: 0, y: 0 }
        p.layout[piece.meta.id] = { x: cur.x + d.x, y: cur.y + d.y }
      } else return false
      this.host.changed()
      return true
    }
    if ((e.key === '[' || e.key === ']') && this.tool === 'direct' && piece) {
      const names = piece.anchors.map((a) => a.name)
      const cur = [...this.selectedAnchors][0]
      const i = cur ? names.indexOf(cur) : -1
      const next = names[(i + (e.key === ']' ? 1 : -1) + names.length) % names.length]
      this.selectedAnchors = new Set([next])
      this.host.status('Anchor ' + next + ' selected (arrows nudge)')
      this.redecorate()
      return true
    }
    if ((e.key === '[' || e.key === ']') && this.tool !== 'seams') {
      const ids = [...this.pieces.keys()]
      const i = this.selectedPiece ? ids.indexOf(this.selectedPiece) : -1
      this.selectedPiece = ids[(i + (e.key === ']' ? 1 : -1) + ids.length) % ids.length]
      this.selectedAnchors.clear()
      this.host.status(pieceLabel(this.pieces.get(this.selectedPiece)) + ' selected')
      this.redecorate()
      return true
    }
    return false
  }

  // ---- Undo / reset ---------------------------------------------------------------
  private snapshot(): string {
    const p = this.host.project()
    return JSON.stringify({ layout: p.layout, edits: p.edits, seams: p.seams, anchors: p.anchors })
  }
  private restore(s: string): void {
    const p = this.host.project()
    const o = JSON.parse(s)
    p.layout = o.layout; p.edits = o.edits; p.seams = o.seams; p.anchors = o.anchors
    this.host.changed()
  }
  pushUndo(snapshot = this.snapshot()): void {
    this.undoStack.push(snapshot)
    if (this.undoStack.length > 200) this.undoStack.shift()
    this.redoStack = []
  }
  undo(): void {
    const s = this.undoStack.pop()
    if (!s) return
    this.redoStack.push(this.snapshot())
    this.restore(s)
  }
  redo(): void {
    const s = this.redoStack.pop()
    if (!s) return
    this.undoStack.push(this.snapshot())
    this.restore(s)
  }
  resetPiece(): void {
    const id = this.selectedPiece
    if (!id) { this.host.status('Select a piece first'); return }
    const p = this.host.project()
    this.pushUndo()
    delete p.edits[id]
    delete p.layout[id]
    this.selectedAnchors.clear()
    this.host.changed()
  }
}

// ---- helpers --------------------------------------------------------------------
function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const node = document.createElementNS(SVG_NS, tag)
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v))
  return node
}
export const svgEl = el

export function toPart(part: SVGGraphicsElement, clientX: number, clientY: number): Pt {
  const m = part.getScreenCTM()
  if (!m) return { x: 0, y: 0 }
  const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse())
  return { x: p.x, y: p.y }
}

export function nearestSegment(piece: Piece, p: Pt): { seg: number; t: number; d: number } {
  let best = { seg: 0, t: 0, d: Infinity }
  piece.segs.forEach((_, i) => {
    for (let k = 0; k <= 40; k++) {
      const q = segPoint(piece, i, k / 40)
      const d = Math.hypot(q.x - p.x, q.y - p.y)
      if (d < best.d) best = { seg: i, t: k / 40, d }
    }
  })
  return best
}

function ensure(p: Project, id: string): PieceEdits {
  if (!p.edits[id]) p.edits[id] = { points: {}, handles: {} }
  return p.edits[id]
}
const pieceLabel = (p: Piece | undefined) => p?.meta.label ?? 'Piece'
const isTyping = (e: KeyboardEvent) => {
  const t = e.target as HTMLElement
  return t instanceof HTMLInputElement || t instanceof HTMLSelectElement || t instanceof HTMLTextAreaElement
}
