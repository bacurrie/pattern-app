// Draws a flat pattern piece (outline, armhole/neck, inner lines, notches) onto a canvas.
// The canvas becomes the texture of the warped 3D panel, so the 3D panel shows the same drawing as the 2D view.
import type { PanelData } from './warp'
import type { Pt } from '../pieces'

export interface PanelStyle { fill: string; line: string; accent: string }

export function drawPanel(p: PanelData, style: PanelStyle): HTMLCanvasElement {
  const { minX, minY, maxX, maxY } = p.box
  const w = maxX - minX, h = maxY - minY
  const k = Math.min(2, 2048 / Math.max(w, h)) // pixels per mm
  const c = document.createElement('canvas')
  c.width = Math.ceil(w * k)
  c.height = Math.ceil(h * k)
  const g = c.getContext('2d')!
  g.setTransform(k, 0, 0, k, -minX * k, -minY * k)
  g.lineJoin = 'round'
  g.lineCap = 'round'
  const path = (pts: Pt[], close = false) => {
    g.beginPath()
    pts.forEach((q, i) => (i ? g.lineTo(q.x, q.y) : g.moveTo(q.x, q.y)))
    if (close) g.closePath()
  }
  // fill
  path(p.poly, true)
  g.fillStyle = style.fill
  g.fill()
  g.save()
  g.clip()
  // inner lines (chest, waist) dashed
  g.strokeStyle = style.line
  g.lineWidth = 1.4
  g.setLineDash([6, 4])
  for (const l of p.lines) { path(l); g.stroke() }
  // fold / centre line
  if (p.foldX !== null) {
    g.setLineDash([2, 4])
    path([{ x: p.foldX, y: minY }, { x: p.foldX, y: maxY }])
    g.stroke()
  }
  g.restore()
  g.setLineDash([])
  // outline
  path(p.poly, true)
  g.strokeStyle = style.line
  g.lineWidth = 2.4
  g.stroke()
  // armhole / neckline / hem
  for (const hl of p.highlights) {
    g.strokeStyle = hl.kind === 'hem' ? style.line : style.accent
    g.lineWidth = hl.kind === 'hem' ? 3.5 : 5
    path(hl.pts)
    g.stroke()
  }
  // notches: small triangles
  g.fillStyle = style.accent
  for (const n of p.notches) {
    g.beginPath()
    g.moveTo(n.x - 4, n.y - 4); g.lineTo(n.x + 4, n.y - 4); g.lineTo(n.x, n.y + 4); g.closePath()
    g.fill()
  }
  return c
}
