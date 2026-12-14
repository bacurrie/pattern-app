// Registry of FreeSewing designs the app can draft.
// To add one: npm install the design (e.g. @freesewing/bella), add an entry, and write its metrics().
import { Brian, i18n as brianI18n } from '@freesewing/brian'
import type { FsDesign, FsI18n, FsPart } from '@freesewing/brian'
import type { PieceMeta } from './pieces'
import type { BodyAnchor, Edge, Seam } from './seams'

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
  pieces: PieceMeta[]
  highlights: (Edge & { kind: 'armhole' | 'neck' | 'hem' })[] // outline edges drawn in the accent colour
  seams: Seam[] // default seam pairs
  anchors: BodyAnchor[] // default body anchors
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
    pieces: [
      { id: 'brian.front', label: 'Front', fold: ['cfNeck', 'cfHem'], lines: ['chest', 'waist'] },
      { id: 'brian.back', label: 'Back', fold: ['cbNeck', 'cbHips'], lines: ['chest', 'waist'] },
      { id: 'library.sleeve', label: 'Sleeve', fold: null, lines: [] },
    ],
    highlights: [
      { piece: 'brian.front', from: 'armhole', to: 's3ArmholeSplit', kind: 'armhole' },
      { piece: 'brian.front', from: 's3CollarSplit', to: 'cfNeck', kind: 'neck' },
      { piece: 'brian.front', from: 'cfHem', to: 'hem', kind: 'hem' },
      { piece: 'brian.back', from: 'armhole', to: 's3ArmholeSplit', kind: 'armhole' },
      { piece: 'brian.back', from: 's3CollarSplit', to: 'cbNeck', kind: 'neck' },
      { piece: 'brian.back', from: 'cbHips', to: 'hem', kind: 'hem' },
      { piece: 'library.sleeve', from: 'bicepsRight', to: 'bicepsLeft', kind: 'armhole' },
      { piece: 'library.sleeve', from: 'wristLeft', to: 'wristRight', kind: 'hem' },
    ],
    seams: [
      { id: 'shoulder', a: { piece: 'brian.front', from: 's3ArmholeSplit', to: 's3CollarSplit' }, b: { piece: 'brian.back', from: 's3ArmholeSplit', to: 's3CollarSplit' }, flip: false },
      { id: 'side', a: { piece: 'brian.front', from: 'hem', to: 'armhole' }, b: { piece: 'brian.back', from: 'hem', to: 'armhole' }, flip: false },
      { id: 'cap-front', a: { piece: 'library.sleeve', from: 'bicepsRight', to: '@top' }, b: { piece: 'brian.front', from: 'armhole', to: 's3ArmholeSplit' }, flip: false },
      { id: 'cap-back', a: { piece: 'library.sleeve', from: '@top', to: 'bicepsLeft' }, b: { piece: 'brian.back', from: 'armhole', to: 's3ArmholeSplit' }, flip: true },
      { id: 'underarm', a: { piece: 'library.sleeve', from: 'bicepsLeft', to: 'wristLeft' }, b: { piece: 'library.sleeve', from: 'wristRight', to: 'bicepsRight' }, flip: true },
    ],
    anchors: [
      { id: 'front-cf', piece: 'brian.front', from: 'cfNeck', to: 'cfHem', line: 'CF' },
      { id: 'back-cb', piece: 'brian.back', from: 'cbNeck', to: 'cbHips', line: 'CB' },
      { id: 'front-side', piece: 'brian.front', from: 'hem', to: 'armhole', line: 'Side' },
      { id: 'back-side', piece: 'brian.back', from: 'hem', to: 'armhole', line: 'Side' },
      { id: 'front-shoulder', piece: 'brian.front', from: 's3ArmholeSplit', to: 's3CollarSplit', line: 'Shoulder' },
      { id: 'back-shoulder', piece: 'brian.back', from: 's3ArmholeSplit', to: 's3CollarSplit', line: 'Shoulder' },
      { id: 'front-chest', piece: 'brian.front', from: 'cbChest', to: 'chest', line: 'Chest' },
      { id: 'front-waist', piece: 'brian.front', from: 'cfWaist', to: 'waist', line: 'Waist' },
      { id: 'back-chest', piece: 'brian.back', from: 'cbChest', to: 'chest', line: 'Chest' },
      { id: 'back-waist', piece: 'brian.back', from: 'cbWaist', to: 'waist', line: 'Waist' },
    ],
  },
]

export const DEFAULT_DESIGN = 'brian'
export const findDesign = (id: string): DesignEntry | undefined => DESIGNS.find((d) => d.id === id)
