// Guide lines on the mannequin: CF, CB, sides, shoulder, neck base, armscye, chest, underbust,
// waist, high hip and hip/seat. Built in mm from the same body frame as the mannequin, so they
// scale with the measurements and follow the pose (the armscye loop sits on the arm root).
import * as THREE from 'three'
import type { BodyFrame } from './body'
import { bodyRingAt } from './body'

export const GRID_LINES = ['CF', 'CB', 'Side', 'Shoulder', 'Neck base', 'Armscye', 'Chest', 'Underbust', 'Waist', 'High hip', 'Hip/seat']

const LIFT = 1.5 // mm off the body surface

export function buildBodyGrid(body: BodyFrame, color: string): THREE.Group {
  const g = new THREE.Group()
  const mat = new THREE.MeshBasicMaterial({ color })
  const tube = (pts: THREE.Vector3[], closed = false) => {
    const curve = new THREE.CatmullRomCurve3(pts, closed)
    const m = new THREE.Mesh(new THREE.TubeGeometry(curve, Math.max(pts.length * 2, 24), 1.6, 5, closed), mat)
    g.add(m)
  }
  const at = (y: number, theta: number) => {
    const r = bodyRingAt(body, y)
    return new THREE.Vector3((r.rx + LIFT) * Math.sin(theta), y, (r.rz + LIFT) * Math.cos(theta))
  }
  const L = body.levels
  // horizontal rings
  const rings: [string, number][] = [['Neck base', L.neckBase - 4], ['Chest', L.chest], ['Underbust', L.underbust], ['Waist', L.waist], ['High hip', L.highHip], ['Hip/seat', L.seat]]
  for (const [name, y] of rings) {
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < 64; i++) pts.push(at(y, (i / 64) * Math.PI * 2))
    tube(pts, true)
    g.add(label(name, at(y, 0.55).add(new THREE.Vector3(6, 6, 6)), color))
  }
  // vertical lines
  const top = L.neckBase - 4, bottom = L.seat - 60
  const verticals: [string, number][] = [['CF', 0], ['CB', Math.PI], ['Side', Math.PI / 2], ['Side', -Math.PI / 2]]
  for (const [name, theta] of verticals) {
    const pts: THREE.Vector3[] = []
    for (let y = top; y >= bottom; y -= 10) pts.push(at(y, theta))
    tube(pts)
    g.add(label(name, at(bottom + 30, theta).add(new THREE.Vector3(Math.sin(theta) * 14, 0, Math.cos(theta) * 14)), color))
  }
  // shoulder lines over the top of the torso (z = 0), from the neck to the shoulder point
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = []
    const x0 = bodyRingAt(body, L.neckBase).rx, x1 = body.shoulderHalf
    for (let i = 0; i <= 16; i++) {
      const x = x0 + ((x1 - x0) * i) / 16
      pts.push(new THREE.Vector3(side * x, surfaceTop(body, x) + LIFT, 0))
    }
    tube(pts)
    if (side > 0) g.add(label('Shoulder', pts[8].clone().add(new THREE.Vector3(0, 14, 0)), color))
  }
  // armscye: a loop around each arm root, square to the arm
  for (const arm of body.arms) {
    const dir = new THREE.Vector3(...arm.dir).normalize()
    const r = arm.profile[2][0] * 1.12
    const c = new THREE.Vector3(...arm.root).add(dir.clone().multiplyScalar(r * 0.15))
    const n1 = new THREE.Vector3(0, 0, 1)
    const n2 = new THREE.Vector3().crossVectors(dir, n1).normalize()
    const pts: THREE.Vector3[] = []
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2
      pts.push(c.clone().add(n1.clone().multiplyScalar(Math.cos(a) * r)).add(n2.clone().multiplyScalar(Math.sin(a) * r)))
    }
    tube(pts, true)
    if (arm.root[0] > 0) g.add(label('Armscye', c.clone().add(new THREE.Vector3(0, 0, r + 14)), color))
  }
  return g
}

// Height of the torso's top surface at a given half-width (on the side silhouette, z = 0).
function surfaceTop(body: BodyFrame, x: number): number {
  const t = body.torso
  for (let i = t.length - 1; i > 0; i--) if (t[i].rx >= x) return t[i].y
  return t[0].y
}

function label(text: string, pos: THREE.Vector3, color: string): THREE.Sprite {
  const c = document.createElement('canvas')
  c.width = 256
  c.height = 64
  const g = c.getContext('2d')!
  g.font = 'bold 34px "Courier New", Courier, monospace'
  g.textBaseline = 'middle'
  g.fillStyle = 'rgba(20, 24, 29, 0.75)'
  const w = Math.min(g.measureText(text).width + 20, 256)
  g.fillRect(0, 8, w, 48)
  g.fillStyle = color
  g.fillText(text, 10, 33)
  const tex = new THREE.CanvasTexture(c)
  tex.colorSpace = THREE.SRGBColorSpace
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }))
  s.scale.set(120, 30, 1) // mm
  s.center.set(0, 0.5)
  s.position.copy(pos)
  s.renderOrder = 10
  return s
}
