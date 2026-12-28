import type { Change, Db } from './model.js'
import type { Dashboard, Profile, Versioned } from './preferences.js'
import type { QualityFact } from './quality.js'
import type { Preferences } from './testosterone.js'

// GET /api/sync and POST /api/sync always return a complete snapshot.
export type SyncStatus = {
  rev: number
  lastSync: string | null
  docker: boolean
  ready: boolean
  running: boolean
  message: string
  error: string
  result: { added: number; updated: number; same: number; total: number } | null
}

export type Settings = { profile: Profile; overview: Dashboard }
export type AccountDetails = {
  login: string
  owner: boolean
  recovery: boolean
  mailEnabled: boolean
  verifiedEmail: string | null
}
export type SheetPreview = {
  dates: number
  entries: number
  visits: number
  skipped: number
  drugs: string[]
  conflicts: string[]
  unrecognized: string[]
  samples: { date: string; name?: string; source: string }[]
}
export type LoginAction = 'open' | 'status' | 'close'
export type LoginStatus = {
  state: 'idle' | 'starting' | 'ready' | 'complete' | 'error'
  message?: string
}
export type Insights = { focus: string[]; facts: QualityFact[] }

// Only the backup envelope has been checked at this point. The server validates the full document.
export type RestoreCandidate = Pick<Db, 'schema'> & { entries: unknown[]; labs: unknown[] }

type LoginRoute = `invitro/${LoginAction}`
export type ApiResponse = {
  data: Db
  account: AccountDetails
  sync: SyncStatus
  cancel: { ok: true }
  insights: Insights
  change: Db
  restore: Db
  sheet: SheetPreview
  'sheet?save=yes': Db
} & { [P in LoginRoute]: LoginStatus } & { [P in keyof Settings]: Versioned<Settings[P]> }

export type GetRoute = 'data' | 'account' | 'sync' | keyof Settings
type Command = { body: Record<string, never>; rev?: never; file?: never }
export type Revision<T> = { body: T; rev: number; file?: never }
type Upload<F> = { file: F; rev: number; body?: never }

export type PostOptions<F> = {
  sync: Command
  cancel: Command
  insights: Revision<Preferences & { day: string }>
  change: Revision<Change>
  restore: Revision<RestoreCandidate>
  sheet: Upload<F>
  'sheet?save=yes': Upload<F>
} & { [P in LoginRoute]: Command } & { [P in keyof Settings]: Revision<Settings[P]> }
