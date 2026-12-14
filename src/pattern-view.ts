// Flat pattern window: shows FreeSewing's SVG inline (units = mm) with pan and zoom.
// Mouse: drag to pan, wheel to zoom. Touch: one finger pans, two fingers pinch.
// Keyboard (when focused): arrows pan, + / - zoom, 0 fits.
interface Box { x: number; y: number; w: number; h: number }

export class PatternView {
  private svg: SVGSVGElement | null = null
  private view: Box = { x: 0, y: 0, w: 100, h: 100 }
  private bounds: Box = { x: 0, y: 0, w: 100, h: 100 }
  private touched = false // has the user panned/zoomed? if not, refit on every redraw
  private pointers = new Map<number, { x: number; y: number }>()
  onView: (() => void) | null = null // called after every pan/zoom
  keyHook: ((e: KeyboardEvent) => boolean) | null = null // return true if the key was handled

  constructor(private stage: HTMLElement) {
    stage.addEventListener('wheel', (e) => {
      e.preventDefault()
      this.zoomBy(Math.exp(e.deltaY * 0.0015), e.clientX, e.clientY)
    }, { passive: false })
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    })
    stage.addEventListener('pointermove', (e) => this.onMove(e))
    const end = (e: PointerEvent) => this.pointers.delete(e.pointerId)
    stage.addEventListener('pointerup', end)
    stage.addEventListener('pointercancel', end)
    stage.addEventListener('keydown', (e) => this.onKey(e))
  }

  get element(): SVGSVGElement | null { return this.svg }

  // Screen size of one SVG unit (mm), for drawing handles at a constant pixel size.
  pxPerMm(): number { return 1 / this.mmPerPixel() }

  show(svgText: string): SVGSVGElement | null {
    const doc = new DOMParser().parseFromString(svgText, 'image/svg+xml')
    const root = doc.documentElement
    if (!(root instanceof SVGSVGElement)) return null
    const vb = root.viewBox.baseVal
    this.bounds = { x: vb.x, y: vb.y, w: vb.width || 100, h: vb.height || 100 }
    root.removeAttribute('width')
    root.removeAttribute('height')
    root.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    root.setAttribute('aria-hidden', 'true')
    const svg = document.importNode(root, true) as unknown as SVGSVGElement
    if (this.svg) this.svg.replaceWith(svg)
    else this.stage.appendChild(svg)
    this.svg = svg
    if (!this.touched) this.fit()
    else this.apply()
    return svg
  }

  clear(): void {
    this.svg?.remove()
    this.svg = null
  }

  fit(): void {
    const pad = Math.max(this.bounds.w, this.bounds.h) * 0.03
    this.view = { x: this.bounds.x - pad, y: this.bounds.y - pad, w: this.bounds.w + 2 * pad, h: this.bounds.h + 2 * pad }
    this.touched = false
    this.apply()
  }

  // factor < 1 zooms in. Zooms around a screen point, or the centre.
  zoomBy(factor: number, clientX?: number, clientY?: number): void {
    const p = clientX === undefined || clientY === undefined
      ? { x: this.view.x + this.view.w / 2, y: this.view.y + this.view.h / 2 }
      : this.toSvg(clientX, clientY)
    const v = this.view
    this.view = { x: p.x - (p.x - v.x) * factor, y: p.y - (p.y - v.y) * factor, w: v.w * factor, h: v.h * factor }
    this.touched = true
    this.apply()
  }

  panBy(dxMm: number, dyMm: number): void {
    this.view.x += dxMm
    this.view.y += dyMm
    this.touched = true
    this.apply()
  }

  private onMove(e: PointerEvent): void {
    const prev = this.pointers.get(e.pointerId)
    if (!prev) return
    const now = { x: e.clientX, y: e.clientY }
    if (this.pointers.size === 2) {
      const other = [...this.pointers.entries()].find(([id]) => id !== e.pointerId)![1]
      const before = Math.hypot(prev.x - other.x, prev.y - other.y)
      const after = Math.hypot(now.x - other.x, now.y - other.y)
      if (before > 0 && after > 0) this.zoomBy(before / after, (now.x + other.x) / 2, (now.y + other.y) / 2)
    } else {
      const s = this.mmPerPixel()
      this.panBy(-(now.x - prev.x) * s, -(now.y - prev.y) * s)
    }
    this.pointers.set(e.pointerId, now)
  }

  private onKey(e: KeyboardEvent): void {
    if (this.keyHook?.(e)) return
    const step = this.view.w * 0.1
    const keys: Record<string, () => void> = {
      ArrowLeft: () => this.panBy(-step, 0),
      ArrowRight: () => this.panBy(step, 0),
      ArrowUp: () => this.panBy(0, -step),
      ArrowDown: () => this.panBy(0, step),
      '+': () => this.zoomBy(0.8),
      '=': () => this.zoomBy(0.8),
      '-': () => this.zoomBy(1.25),
      '0': () => this.fit(),
    }
    if (keys[e.key]) {
      e.preventDefault()
      keys[e.key]()
    }
  }

  private mmPerPixel(): number {
    const r = this.stage.getBoundingClientRect()
    return Math.max(this.view.w / Math.max(r.width, 1), this.view.h / Math.max(r.height, 1))
  }

  private toSvg(clientX: number, clientY: number): { x: number; y: number } {
    const ctm = this.svg?.getScreenCTM()
    if (!this.svg || !ctm) return { x: this.view.x + this.view.w / 2, y: this.view.y + this.view.h / 2 }
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }

  private apply(): void {
    const v = this.view
    this.svg?.setAttribute('viewBox', [v.x, v.y, v.w, v.h].join(' '))
    this.onView?.()
  }
}
