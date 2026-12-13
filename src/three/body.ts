// Pure geometry maths for the mannequin and garment shell (no three.js objects here).
// Units: millimetres, y up, floor at y = 0, body centred on x = 0, front facing +z.
import type { GarmentMetrics } from '../designs'

export interface Ring { y: number; rx: number; rz: number } // horizontal ellipse: half-width, half-depth
export interface Limb { root: [number, number, number]; dir: [number, number, number]; profile: [number, number][] } // profile: [radius, distance along limb]

export interface BodyFrame {
  torso: Ring[] // bottom to top
  arms: Limb[]
  legs: Limb[]
  head: { y: number; r: number }
  hpsY: number
  waistY: number
  height: number
}

export interface GarmentShell {
  body: Ring[]
  sleeves: Limb[]
  tight: string[] // places where the garment is smaller than the body (negative ease)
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

const ARM_SPREAD = (14 * Math.PI) / 180 // A-pose angle from vertical

export function buildBody(m: Record<string, number>): BodyFrame {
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

  const chestE = ellipseFor(chest, 0.68)
  const seatE = ellipseFor(seat, 0.8)
  const torso: Ring[] = [
    { y: crotchY + 25, rx: seatE.rx * 0.78, rz: seatE.rz * 0.55 },
    { y: waistY - waistToSeat, ...seatE },
    { y: waistY - waistToHips, ...ellipseFor(hips, 0.74) },
    { y: waistY, ...ellipseFor(waist, 0.72) },
    { y: (waistY + armpitY) / 2, ...ellipseFor((waist + chest) / 2, 0.7) },
    { y: armpitY, ...chestE },
    { y: armpitY + (shoulderY - armpitY) * 0.65, rx: Math.max(chestE.rx, s2s * 0.46), rz: chestE.rz * 0.85 },
    { y: shoulderY, rx: s2s * 0.44, rz: chestE.rz * 0.6 },
    { y: hpsY, rx: neckR * 1.2, rz: neckR * 1.1 },
    { y: hpsY + 70, rx: neckR, rz: neckR },
  ]

  const bicepsR = biceps / (2 * Math.PI)
  const wristR = wrist / (2 * Math.PI)
  const arms: Limb[] = [-1, 1].map((side) => ({
    root: [side * (s2s / 2 - bicepsR * 0.55), shoulderY - bicepsR * 0.9, 0],
    dir: [side * Math.sin(ARM_SPREAD), -Math.cos(ARM_SPREAD), 0],
    profile: [[0, -bicepsR * 0.6], [bicepsR * 0.9, -bicepsR * 0.2], [bicepsR, armLen * 0.2], [bicepsR * 0.8, armLen * 0.5], [(bicepsR * 0.8 + wristR) / 2, armLen * 0.75], [wristR, armLen], [wristR * 1.25, armLen + 60], [wristR * 0.9, armLen + 160], [0, armLen + 185]],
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

  const headR = head / (2 * Math.PI) * 1.05
  return { torso, arms, legs, head: { y: hpsY + 70 + headR * 0.85, r: headR }, hpsY, waistY, height: hpsY + 70 + headR * 2 }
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

// Approximate garment shell from the pattern's key dimensions. A proportion guide, not a drape.
export function buildGarment(body: BodyFrame, g: GarmentMetrics): GarmentShell {
  const tight: string[] = []
  const gap = 4 // minimum visible clearance in mm
  const ring = (label: string, depth: number, circ: number): Ring => {
    const y = body.hpsY - depth
    const b = bodyRingAt(body, y)
    const k = b.rz / b.rx
    let e = ellipseFor(circ, k)
    if (e.rx < b.rx + gap) {
      tight.push(label)
      e = { rx: b.rx + gap, rz: b.rz + gap }
    }
    return { y, ...e }
  }
  const shoulderBody = bodyRingAt(body, body.hpsY - g.shoulderDrop)
  const rings: Ring[] = [
    ring('hem', g.length, g.hemCirc),
    ring('waist', g.waistDepth, g.waistCirc),
    ring('chest', g.armholeDepth, g.chestCirc),
    { y: body.hpsY - (g.shoulderDrop + g.armholeDepth) * 0.45, rx: Math.max(g.shoulderHalfWidth * 0.98, bodyRingAt(body, body.hpsY - (g.shoulderDrop + g.armholeDepth) * 0.45).rx + gap), rz: ellipseFor(g.chestCirc, 0.62).rz * 0.95 },
    { y: body.hpsY - g.shoulderDrop, rx: Math.max(g.shoulderHalfWidth, shoulderBody.rx + gap), rz: shoulderBody.rz + 12 },
    { y: body.hpsY - g.frontNeckDepth * 0.25, rx: g.neckHalfWidth, rz: g.neckHalfWidth * 0.9 },
  ].sort((a, b) => a.y - b.y)

  const sleeves: Limb[] = []
  if (g.sleeveLength > 0) {
    for (const arm of body.arms) {
      const armR = arm.profile[2][0]
      const wristBodyR = arm.profile[5][0]
      const topR = Math.max(g.sleeveTopCirc / (2 * Math.PI), armR + gap)
      const wristR = Math.max(g.sleeveWristCirc / (2 * Math.PI), wristBodyR + gap)
      if (g.sleeveTopCirc / (2 * Math.PI) < armR + gap && !tight.includes('sleeve')) tight.push('sleeve')
      const len = g.sleeveLength * 0.92 // part of the length sits in the cap, over the shoulder
      sleeves.push({ root: arm.root, dir: arm.dir, profile: [[topR * 0.85, -armR * 0.4], [topR, armR * 0.4], [(topR + wristR) / 2 + 4, len * 0.55], [wristR, len]] })
    }
  }
  return { body: rings, sleeves, tight }
}
