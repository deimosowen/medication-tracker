import { setJournalZone } from '../shared/dates'
import { defaultAssumedTime } from '../shared/exposure'

const setting = (name: string) =>
  typeof document === 'undefined'
    ? undefined
    : document.querySelector<HTMLMetaElement>('meta[name="journal-' + name + '"]')?.content
export const journalName = setting('name') || 'MedLog'
export const namespace = setting('namespace') || 'medlog'
export const assumedEntryTime = setting('default-time') || defaultAssumedTime
export const journalZone = setting('zone')
if (journalZone) setJournalZone(journalZone)
