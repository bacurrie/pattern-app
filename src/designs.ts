// Registry of FreeSewing designs the app can draft.
// To add one: npm install the design (e.g. @freesewing/bella), add an entry, and write its metrics().
import { Brian, i18n as brianI18n } from '@freesewing/brian'
import type { FsDesign, FsI18n, FsPart } from '@freesewing/brian'

// Key garment dimensions in mm, read off the drafted pattern. The 3D shell is built from these.
export interface GarmentMetrics {
  neckHalfWidth: number // HPS distance from centre front
  frontNeckDepth: number
  shoulderHalfWidth: number // shoulder point distance from centre
  shoulderDrop: number // shoulder point below HPS
  armholeDepth: number // armhole (underarm) below HPS
  chestCirc: number // full garment circumference at the underarm
  waistCirc: number
  waistDepth: number // waist line below HPS
  hemCirc: number
  length: number // HPS to hem
  sleeveLength: number // sleeve cap top to wrist
  sleeveTopCirc: number // sleeve width at the biceps line
  sleeveWristCirc: number
}

export interface DesignEntry {
  id: string
  label: string
  description: string
  Design: FsDesign
  i18n: FsI18n
  metrics: (parts: Record<string, FsPart>) => GarmentMetrics | null
}

function brianMetrics(parts: Record<string, FsPart>): GarmentMetrics | null {
  const f = parts['brian.front']?.points
  const s = parts['library.sleeve']?.points
  if (!f?.hps || !f.armhole || !f.cfHem) return null
  return {
    neckHalfWidth: f.hps.x,
    frontNeckDepth: f.cfNeck ? f.cfNeck.y - f.hps.y : 60,
    shoulderHalfWidth: f.shoulder.x,
    shoulderDrop: f.shoulder.y - f.hps.y,
    armholeDepth: f.armhole.y - f.hps.y,
    chestCirc: 4 * f.armhole.x, // front is a quarter of the body (cut on fold)
    waistCirc: 4 * (f.waist?.x ?? f.armhole.x),
    waistDepth: (f.waist?.y ?? f.armhole.y) - f.hps.y,
    hemCirc: 4 * (f.hem?.x ?? f.hips?.x ?? f.armhole.x),
    length: f.cfHem.y - f.hps.y,
    sleeveLength: s?.sleeveTop && s.centerWrist ? s.centerWrist.y - s.sleeveTop.y : 0,
    sleeveTopCirc: s?.bicepsLeft && s.bicepsRight ? s.bicepsRight.x - s.bicepsLeft.x : 0,
    sleeveWristCirc: s?.wristLeft && s.wristRight ? s.wristRight.x - s.wristLeft.x : 0,
  }
}

export const DESIGNS: DesignEntry[] = [
  {
    id: 'brian',
    label: 'Brian (body block)',
    description: 'FreeSewing basic body block: back, front (on fold) and sleeve.',
    Design: Brian,
    i18n: brianI18n,
    metrics: brianMetrics,
  },
]

export const DEFAULT_DESIGN = 'brian'
export const findDesign = (id: string): DesignEntry | undefined => DESIGNS.find((d) => d.id === id)
