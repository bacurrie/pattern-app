// Minimal hand-written types for the FreeSewing packages we use.
// FreeSewing ships plain .mjs without types; these cover only what this app touches.

declare module '@freesewing/brian' {
  export interface FsPoint { x: number; y: number }
  export interface FsPart { points: Record<string, FsPoint> }
  export type FsMenu = string | false | ((settings: unknown, merged: Record<string, unknown>) => string | false)
  export interface FsOptionConfig {
    pct?: number; deg?: number; mm?: number; count?: number; bool?: boolean
    list?: (string | number)[]; dflt?: string | number
    min?: number; max?: number; menu?: FsMenu
  }
  export type FsOptionValue = number | boolean | string
  export interface FsSettings {
    measurements?: Record<string, number>
    options?: Record<string, FsOptionValue>
    sa?: number
    complete?: boolean
    units?: 'metric' | 'imperial'
  }
  export interface FsLogs { pattern: { error: unknown[]; warn: unknown[] } }
  export interface FsPattern {
    on(hook: 'insertText', method: (locale: string, text: string) => string): FsPattern
    draft(): FsPattern
    render(): string
    getLogs(): FsLogs
    parts: Record<string, FsPart>[]
  }
  export interface FsDesign {
    new (settings?: FsSettings): FsPattern
    patternConfig: {
      measurements: string[]
      optionalMeasurements: string[]
      options: Record<string, FsOptionConfig | FsOptionValue>
    }
  }
  export interface FsI18n { en: { t: string; d: string; o: Record<string, { t: string; d: string }>; p: Record<string, string>; s: Record<string, string> } }
  export const Brian: FsDesign
  export const i18n: FsI18n
}

declare module '@freesewing/models' {
  export const sizes: Record<string, number[]>
}

declare module '@freesewing/config' {
  export const degreeMeasurements: string[]
}

declare module '@freesewing/plugin-annotations' {
  export const i18n: { en: Record<string, string> }
}
