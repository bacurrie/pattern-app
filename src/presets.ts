import * as models from '@freesewing/models'

// Preset measurement sets from @freesewing/models (FreeSewing's sized "neckstimate" models).
export interface Preset { id: string; label: string; measurements: Record<string, number> }

const GROUPS: { key: string; label: string }[] = [
  { key: 'cisFemaleAdult', label: 'Women' },
  { key: 'cisMaleAdult', label: 'Men' },
]

const all = models as unknown as Record<string, Record<string, number>>

export const PRESETS: Preset[] = GROUPS.flatMap(({ key, label }) =>
  (models.sizes[key] ?? []).map((size) => {
    const measurements = { ...all[key + size] }
    const chestCm = Math.round(measurements.chest / 10)
    return { id: key + size, label: label + ' ' + size + ' (chest ' + chestCm + ' cm)', measurements }
  }),
)

export const DEFAULT_PRESET = 'cisMaleAdult40'
export const findPreset = (id: string | null): Preset | undefined => PRESETS.find((p) => p.id === id)
