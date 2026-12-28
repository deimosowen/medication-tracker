import { z } from 'zod'
import { forms, normalize, units } from '../shared/model.js'
import { defaultAssumedTime } from '../shared/exposure.js'

const identifier = z.string().regex(/^[a-z][a-z0-9_-]{0,31}$/)
const label = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .regex(/^[\p{L}\p{M}\p{N} ._()–-]+$/u)
const name = z.string().trim().min(1).max(180)
const preset = z.strictObject({
  name,
  form: z.enum(forms),
  unit: z.enum(units),
  color: z.number().int().min(0).max(9),
  aliases: z.array(name).max(20).default([]),
})
const sheetSettings = z.strictObject({
  sheets: z.array(name).max(10).default([]),
  source: identifier.default('medication'),
  previousSources: z.array(identifier).max(10).default([]),
  presets: z.array(preset).max(100).default([]),
})
export type ImportSettings = z.output<typeof sheetSettings>
export function parseImportSettings(value: unknown): ImportSettings {
  const options = sheetSettings.parse(value)
  const names = options.presets.map((p) => normalize(p.name))
  if (new Set(names).size !== names.length) throw Error('Duplicate import preset')
  return options
}

export function instanceOptions(env: NodeJS.ProcessEnv) {
  // Read only explicitly supported values. Never expose the server environment to the client.
  try {
    return {
      name: label.parse(env.MEDLOG_NAME ?? 'MedLog'),
      namespace: identifier.parse(env.MEDLOG_NAMESPACE ?? 'medlog'),
      assumedTime: z
        .string()
        .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/)
        .parse(env.MEDLOG_DEFAULT_TIME ?? defaultAssumedTime),
      legacyFile: z
        .string()
        .regex(/^[a-zA-Z0-9_-]{1,60}\.json$/)
        .parse(env.MEDLOG_LEGACY_FILE ?? 'journal.json'),
      imports: parseImportSettings(JSON.parse(env.MEDLOG_IMPORT_OPTIONS ?? '{}')),
    }
  } catch {
    throw Error('Invalid MedLog instance configuration')
  }
}
export const instance = instanceOptions(process.env)

export function clientSettings() {
  // Values are restricted to safe attribute characters above. Import defaults stay server-side.
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  if (!/^[a-zA-Z0-9_+./:-]+$/.test(zone)) throw Error('Invalid time zone')
  return [
    ['journal-name', instance.name],
    ['journal-namespace', instance.namespace],
    ['journal-default-time', instance.assumedTime],
    ['journal-zone', zone],
  ]
    .map(([key, value]) => '<meta name="' + key + '" content="' + value + '">')
    .join('')
}
