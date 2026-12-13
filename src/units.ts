// Everything is stored in millimetres. Units only change what the inputs show.
export type Unit = 'mm' | 'cm' | 'in'

export const UNITS: Unit[] = ['mm', 'cm', 'in']
const MM_PER: Record<Unit, number> = { mm: 1, cm: 10, in: 25.4 }
const DECIMALS: Record<Unit, number> = { mm: 0, cm: 1, in: 2 }
const STEP: Record<Unit, string> = { mm: '1', cm: '0.1', in: '0.125' }

export const toUnit = (mm: number, unit: Unit): number => round(mm / MM_PER[unit], DECIMALS[unit])
export const fromUnit = (value: number, unit: Unit): number => value * MM_PER[unit]
export const stepFor = (unit: Unit): string => STEP[unit]
export const formatLength = (mm: number, unit: Unit): string => toUnit(mm, unit) + ' ' + unit

function round(n: number, decimals: number): number {
  const f = Math.pow(10, decimals)
  return Math.round(n * f) / f
}
