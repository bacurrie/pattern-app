// Seams (which edges sew together) and body anchors (edges pinned to a line on the mannequin).
// Edges are named by FreeSewing point names, so they survive point edits and re-drafts.
import type { Piece, Pt } from './pieces'
import { edgePolyline, polylineLength } from './pieces'

export interface Edge { piece: string; from: string; to: string } // walk forward along the outline from -> to
export interface Seam { id: string; a: Edge; b: Edge; flip: boolean } // flip: b runs to -> from

// Lines on the mannequin. Vertical lines fix where a piece wraps around the body,
// horizontal lines fix heights, Shoulder closes the piece over the top of the shoulder.
export type BodyLine = 'CF' | 'CB' | 'Side' | 'Shoulder' | 'NeckBase' | 'Armscye' | 'Chest' | 'Underbust' | 'Waist' | 'HighHip' | 'Hip'

export const BODY_LINES: { id: BodyLine; label: string; kind: 'vertical' | 'horizontal' | 'shoulder' }[] = [
  { id: 'CF', label: 'CF', kind: 'vertical' },
  { id: 'CB', label: 'CB', kind: 'vertical' },
  { id: 'Side', label: 'Side', kind: 'vertical' },
  { id: 'Shoulder', label: 'Shoulder', kind: 'shoulder' },
  { id: 'NeckBase', label: 'Neck base', kind: 'horizontal' },
  { id: 'Armscye', label: 'Armscye', kind: 'horizontal' },
  { id: 'Chest', label: 'Chest', kind: 'horizontal' },
  { id: 'Underbust', label: 'Underbust', kind: 'horizontal' },
  { id: 'Waist', label: 'Waist', kind: 'horizontal' },
  { id: 'HighHip', label: 'High hip', kind: 'horizontal' },
  { id: 'Hip', label: 'Hip/seat', kind: 'horizontal' },
]
export const bodyLineInfo = (id: BodyLine) => BODY_LINES.find((l) => l.id === id)!

// to === undefined pins a single point. For horizontal lines only the height of the
// edge's two end points matters (so a chest line drawn across the piece works).
export interface BodyAnchor { id: string; piece: string; from: string; to?: string; line: BodyLine }

export function edgePoints(pieces: Map<string, Piece>, e: Edge): Pt[] {
  const p = pieces.get(e.piece)
  return p ? edgePolyline(p, e.from, e.to) : []
}

export function seamLengths(pieces: Map<string, Piece>, s: Seam): { a: number; b: number } {
  return { a: polylineLength(edgePoints(pieces, s.a)), b: polylineLength(edgePoints(pieces, s.b)) }
}

let counter = 0
export const newId = (prefix: string): string => prefix + '-' + Date.now().toString(36) + '-' + (counter++).toString(36)
