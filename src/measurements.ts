import { degreeMeasurements } from '@freesewing/config'

// Plain-language labels. Anything not listed falls back to a split camelCase name.
const LABELS: Record<string, string> = {
  biceps: 'Biceps circumference',
  chest: 'Chest circumference',
  highBust: 'High bust circumference',
  hpsToBust: 'HPS to bust',
  hpsToWaistBack: 'HPS to waist (back)',
  neck: 'Neck circumference',
  shoulderToShoulder: 'Shoulder to shoulder',
  shoulderSlope: 'Shoulder slope',
  waistToArmpit: 'Waist to armpit',
  waistToHips: 'Waist to hips',
  shoulderToWrist: 'Shoulder to wrist (arm length)',
  wrist: 'Wrist circumference',
  waist: 'Waist circumference',
  hips: 'Hips circumference',
  seat: 'Seat circumference',
  waistToSeat: 'Waist to seat',
  waistToFloor: 'Waist to floor',
  head: 'Head circumference',
}

// Measurements the mannequin uses on top of whatever the design needs.
export const MANNEQUIN_MEASUREMENTS = ['waist', 'hips', 'seat', 'waistToSeat', 'waistToFloor', 'head']

export const isDegree = (name: string): boolean => degreeMeasurements.includes(name)

export function labelFor(name: string): string {
  if (LABELS[name]) return LABELS[name]
  const words = name.replace(/([A-Z])/g, ' $1').toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
