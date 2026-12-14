// Pure geometry maths for the mannequin (no three.js objects here).
// Units: millimetres, y up, floor at y = 0, body centred on x = 0, front facing +z.

export interface Ring { y: number; rx: number; rz: number } // horizontal ellipse: half-width, half-depth
export interface Limb { root: [number, number, number]; dir: [number, number, number]; profile: [number, number][] } // profile: [radius, distance along limb]
export type Pose = 'relaxed' | 'tpose'

export interface BodyLevels {
  neckBase: number; shoulder: number; armpit: number; chest: number; underbust: number
  waist: number; highHip: number; seat: number; crotch: number
}

export interface BodyFrame {
  torso: Ring[] // bottom to top
  arms: Limb[]
  legs: Limb[]
  head: { y: number; r: number }
  hpsY: number
  waistY: number
  height: number
  levels: BodyLevels
  neckR: number
  shoulderHalf: number // half of shoulder-to-shoulder
}

// Ramanujan's approximation of an ellipse perimeter.
export function ellipsePerimeter(a: number, b: number): number {
  return Math.PI * (3 * (a + b) - Math.sqrt((3 * a + b) * (a + 3 * b)))
}
// Ellipse with circumference c and depth/width ratio k.
export function ellipseFor(c: number, k: number): { rx: number; rz: number } {
  const rx = c / ellipsePerimeter(1, k)
  return { rx, rz: rx * k }
}

const ARM_SPREAD = (20 * Math.PI) / 180 // relaxed pose: arm angle from vertical

export function buildBody(m: Record<string, number>, pose: Pose = 'relaxed'): BodyFrame {
  const chest = m.chest || 950
  const waist = m.waist || chest * 0.86
  const hips = m.hips || chest * 0.95
  const seat = m.seat || hips * 1.02
  const neck = m.neck || chest * 0.38
  const s2s = m.shoulderToShoulder || chest * 0.44
  const hpsToWaist = m.hpsToWaistBack || 430
  const waistToFloor = m.waistToFloor || hpsToWaist * 2.4
  const waistToArmpit = m.waistToArmpit || hpsToWaist * 0.48
  const waistToHips = m.waistToHips || 120
  const waistToSeat = m.waistToSeat || Math.max(waistToHips + 60, 200)
  const waistToUnderbust = m.waistToUnderbust || waistToArmpit * 0.45
  const crotchDepth = m.crotchDepth || waistToSeat * 1.25
  const slope = ((m.shoulderSlope || 13) * Math.PI) / 180
  const biceps = m.biceps || chest * 0.3
  const wrist = m.wrist || biceps * 0.55
  const armLen = m.shoulderToWrist || hpsToWaist * 1.35
  const head = m.head || neck * 1.45

  const waistY = waistToFloor
  const hpsY = waistY + hpsToWaist
  const neckR = neck / (2 * Math.PI)
  const shoulderY = hpsY - Math.tan(slope) * Math.max(s2s / 2 - neckR, 0)
  const armpitY = waistY + waistToArmpit
  const crotchY = waistY - crotchDepth

  const chestE = ellipseFor(chest, 0.74)
  const seatE = ellipseFor(seat, 0.8)
  const torso: Ring[] = [
    { y: crotchY + 25, rx: seatE.rx * 0.78, rz: seatE.rz * 0.55 },
    { y: waistY - waistToSeat, ...seatE },
    { y: waistY - waistToHips, ...ellipseFor(hips, 0.74) },
    { y: waistY, ...ellipseFor(waist, 0.72) },
    { y: (waistY + armpitY) / 2, ...ellipseFor((waist + chest) / 2, 0.7) },
    { y: armpitY, ...chestE },
    { y: armpitY + (shoulderY - armpitY) * 0.6, rx: Math.max(chestE.rx, s2s * 0.46), rz: chestE.rz * 0.88 },
    { y: shoulderY, rx: s2s * 0.46, rz: chestE.rz * 0.62 },
    { y: (shoulderY + hpsY) / 2 + 6, rx: s2s * 0.3, rz: chestE.rz * 0.5 },
    { y: hpsY, rx: neckR * 1.15, rz: neckR * 1.08 },
    { y: hpsY + 70, rx: neckR, rz: neckR },
  ]

  const bicepsR = biceps / (2 * Math.PI)
  const wristR = wrist / (2 * Math.PI)
  const armDir = (side: number): [number, number, number] =>
    pose === 'tpose' ? [side, 0, 0] : [side * Math.sin(ARM_SPREAD), -Math.cos(ARM_SPREAD), 0]
  const arms: Limb[] = [-1, 1].map((side) => ({
    root: [side * (s2s / 2 - bicepsR * 0.35), shoulderY - bicepsR * 1.05, 0],
    dir: armDir(side),
    profile: [[0, -bicepsR * 0.75], [bicepsR * 0.95, -bicepsR * 0.25], [bicepsR, armLen * 0.2], [bicepsR * 0.8, armLen * 0.5], [(bicepsR * 0.8 + wristR) / 2, armLen * 0.75], [wristR, armLen], [wristR * 1.25, armLen + 60], [wristR * 0.9, armLen + 160], [0, armLen + 185]],
  }))

  const upperLegR = (m.upperLeg || seat * 0.6) / (2 * Math.PI)
  const kneeR = (m.knee || seat * 0.38) / (2 * Math.PI)
  const ankleR = (m.ankle || seat * 0.24) / (2 * Math.PI)
  const kneeY = waistY - (m.waistToKnee || waistToFloor * 0.55)
  const legTop = crotchY + 60
  const legs: Limb[] = [-1, 1].map((side) => ({
    root: [side * seatE.rx * 0.45, legTop, 0],
    dir: [0, -1, 0],
    profile: [[0, -20], [upperLegR, 0], [upperLegR * 0.95, (legTop - kneeY) * 0.3], [kneeR, legTop - kneeY], [kneeR * 0.85, (legTop - kneeY) * 1.6], [ankleR, legTop - 90], [ankleR * 1.15, legTop - 10], [0, legTop]],
  }))

  const headR = (head / (2 * Math.PI)) * 1.05
  return {
    torso: densify(torso), arms, legs, head: { y: hpsY + 70 + headR * 0.85, r: headR }, hpsY, waistY,
    height: hpsY + 70 + headR * 2,
    levels: {
      neckBase: hpsY, shoulder: shoulderY, armpit: armpitY, chest: armpitY, underbust: waistY + waistToUnderbust,
      waist: waistY, highHip: waistY - waistToHips, seat: waistY - waistToSeat, crotch: crotchY,
    },
    neckR, shoulderHalf: s2s / 2,
  }
}

// Body half-width/half-depth at a given height, linearly interpolated between torso rings.
export function bodyRingAt(body: BodyFrame, y: number): Ring {
  const t = body.torso
  if (y <= t[0].y) return { ...t[0], y }
  for (let i = 1; i < t.length; i++) {
    if (y <= t[i].y) {
      const a = t[i - 1], b = t[i], u = (y - a.y) / (b.y - a.y)
      return { y, rx: a.rx + (b.rx - a.rx) * u, rz: a.rz + (b.rz - a.rz) * u }
    }
  }
  return { ...t[t.length - 1], y }
}

// Smooth the key rings into many (Catmull-Rom on the radii, linear in height), so the
// mannequin mesh and the garment warp use exactly the same surface.
function densify(rings: Ring[], per = 8): Ring[] {
  const out: Ring[] = []
  const at = (i: number) => rings[Math.min(Math.max(i, 0), rings.length - 1)]
  const cr = (p0: number, p1: number, p2: number, p3: number, t: number) =>
    0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t)
  for (let i = 0; i < rings.length - 1; i++)
    for (let k = 0; k < per; k++) {
      const t = k / per
      const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
      out.push({ y: b.y + (c.y - b.y) * t, rx: Math.max(cr(a.rx, b.rx, c.rx, d.rx, t), 1), rz: Math.max(cr(a.rz, b.rz, c.rz, d.rz, t), 1) })
    }
  out.push({ ...rings[rings.length - 1] })
  return out
}
