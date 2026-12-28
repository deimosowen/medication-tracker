import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { Pool, type PoolClient, type QueryResultRow } from 'pg'
import type { Settings } from '../shared/contracts.js'
import type { Versioned } from '../shared/preferences.js'
import { type Db, emptyDb } from '../shared/model.js'
import { today } from '../shared/dates.js'
import { blankProfile, defaultDashboard, dashboardSchema, profileSchema } from '../shared/preferences.js'
import { validate } from './store.js'

export type Identity = {
  id: string
  login: string
  owner: boolean
  context: string
  expires: number
  recovery: boolean
}
export type Principal = Identity & { digest: string }
export type Credential = { id: string; verifier: string }
export type AccountField = 'password' | 'login' | 'recovery'
export type MailAction = 'signup' | 'reset' | 'bind'
export type MailResult = { account_id: string; previous_email: string | null }
export interface MailAccounts {
  issueEmail(
    action: MailAction,
    address: string,
    addressKey: string,
    ticketHash: string,
    codeHash: string,
    session?: string,
    expected?: string,
  ): Promise<'send' | 'skip' | 'unavailable' | 'expired'>
  completeEmail(
    action: MailAction,
    ticketHash: string,
    codeHash: string,
    session?: string,
    verifier?: string,
  ): Promise<MailResult | null>
}
export interface Accounts {
  credentials(login: string): Promise<Credential | null>
  register(login: string, verifier: string): Promise<string | null>
  start(id: string, verifier: string, digest: string): Promise<boolean>
  session(digest: string, touch: boolean): Promise<Identity | null>
  end(digest: string): Promise<void>
  edit(digest: string, expected: string, field: AccountField, value: string): Promise<boolean>
  recover(login: string, proof: string, verifier: string): Promise<string | null>
}
export const fault = (status: number, message: string) => Object.assign(Error(message), { status })
const expired = () => fault(401, 'Войдите в журнал заново.')
const conflict = () => fault(409, 'Данные уже изменились. Обновите страницу перед сохранением.')
export const settingsConflict = () =>
  fault(409, 'Настройки изменились в другом окне. Обновите страницу и повторите изменение.')
export const secret = (path: string) => {
  const key = fs.readFileSync(path, 'utf8').trim()
  if (!/^[a-f0-9]{64}$/.test(key)) throw Error('Проверьте ключ доступа к базе.')
  return key
}
export function pgPool(kind: 'data' | 'auth' | 'provision' = 'data') {
  const admin = kind === 'provision'
  const auth = kind === 'auth'
  const host = process.env.JOURNAL_PG_SOCKET
  if (!host?.startsWith('/')) throw Error('Для базы нужен локальный сокет PostgreSQL.')
  const pool = new Pool({
    host,
    port: 5432,
    database: 'journal',
    user: admin ? 'postgres' : auth ? 'journal_auth' : 'journal_app',
    password: secret(admin ? '/run/db-admin/key' : auth ? '/run/db-access/auth' : '/run/db-access/key'),
    application_name: admin ? 'journal-migration' : 'journal',
    max: admin ? 1 : 6,
    idleTimeoutMillis: 15000,
    connectionTimeoutMillis: 5000,
    statement_timeout: admin ? 120000 : 20000,
    lock_timeout: admin ? 30000 : 5000,
    idle_in_transaction_session_timeout: 30000,
  })
  pool.on('error', () => console.error('Закрылось соединение с базой данных.'))
  return pool
}
export type Action = 'edit' | 'sheet' | 'restore' | 'sync'
type Setting = keyof Settings
type Documents = Settings & { journal: Db }
type DocumentKind = keyof Documents
type Document<K extends DocumentKind> = { rev: string; body: Documents[K] }
type Preference = Versioned<Settings[Setting]>
export interface DataStore {
  read(): Promise<Db>
  status(): Promise<{ rev: number; lastSync: string | null }>
  commit(expected: number | null, change: (draft: Db) => void, reason?: Action): Promise<Db>
  preference(kind: Setting): Promise<Preference>
  savePreference(kind: Setting, revision: number, data: unknown): Promise<Preference>
}
export class Database implements Accounts, MailAccounts {
  constructor(
    readonly pool = pgPool(),
    private identityPool = pgPool('auth'),
  ) {}
  async close() {
    await Promise.all([this.pool.end(), this.identityPool.end()])
  }
  private async first<T extends QueryResultRow>(sql: string, params: unknown[]) {
    const result = await this.identityPool.query<T>(sql, params)
    return result.rows[0] ?? null
  }
  async ready() {
    const {
      rows: [row],
    } = await this.pool.query<{ ok: boolean }>(
      `SELECT current_user='journal_app'
      AND NOT rolsuper AND NOT rolbypassrls
      AND row_security_active('journal.documents') AND row_security_active('journal.snapshots')
      AND NOT has_table_privilege('journal.accounts','SELECT')
      AND NOT has_table_privilege('journal.sessions','SELECT')
      AND NOT has_function_privilege('journal.credentials(text)','EXECUTE') AS ok
      FROM pg_roles WHERE rolname=current_user`,
      [],
    )
    const auth = await this.first<{ ok: boolean }>(
      `SELECT current_user='journal_auth'
      AND NOT rolsuper AND NOT rolbypassrls
      AND NOT has_table_privilege('journal.documents','SELECT')
      AND NOT has_table_privilege('journal.snapshots','SELECT')
      AND NOT has_table_privilege('journal.accounts','SELECT')
      AND NOT has_table_privilege('journal.sessions','SELECT')
      AND has_function_privilege('journal.credentials(text)','EXECUTE') AS ok
      FROM pg_roles WHERE rolname=current_user`,
      [],
    )
    if (!row?.ok || !auth?.ok) throw Error('Изоляция данных не включена.')
  }
  async mailEnabled() {
    return (await this.first<{ enabled: boolean }>('SELECT journal.email_policy() AS enabled', [])).enabled
  }
  async verifiedEmail(token: string) {
    return (
      await this.first<{ email: string | null }>('SELECT journal.email_for_session($1) AS email', [token])
    ).email
  }
  async issueEmail(
    action: MailAction,
    address: string,
    addressKey: string,
    ticketHash: string,
    codeHash: string,
    session?: string,
    expected?: string,
  ) {
    return (
      await this.first<{ status: 'send' | 'skip' | 'unavailable' | 'expired' }>(
        'SELECT journal.issue_email($1,$2,$3,$4,$5,$6,$7) AS status',
        [action, address, addressKey, ticketHash, codeHash, session ?? null, expected ?? null],
      )
    ).status
  }
  completeEmail(
    action: MailAction,
    ticketHash: string,
    codeHash: string,
    session?: string,
    verifier?: string,
  ) {
    return this.first<MailResult>('SELECT * FROM journal.complete_email($1,$2,$3,$4,$5,$6,$7,$8)', [
      action,
      ticketHash,
      codeHash,
      session ?? null,
      verifier ?? null,
      emptyDb(),
      blankProfile,
      defaultDashboard,
    ])
  }
  credentials(login: string) {
    return this.first<Credential>('SELECT * FROM journal.credentials($1)', [login])
  }
  async register(login: string, verifier: string) {
    return (
      await this.first<{ uid: string | null }>('SELECT journal.register($1,$2,$3,$4,$5) AS uid', [
        login,
        verifier,
        emptyDb(),
        blankProfile,
        defaultDashboard,
      ])
    ).uid
  }
  async start(id: string, verifier: string, digest: string) {
    return (
      await this.first<{ ok: boolean }>('SELECT journal.start_session($1,$2,$3) AS ok', [
        id,
        verifier,
        digest,
      ])
    ).ok
  }
  session(digest: string, touch: boolean) {
    return this.first<Identity>('SELECT * FROM journal.lookup_session($1,$2)', [digest, touch])
  }
  async end(digest: string) {
    await this.identityPool.query('SELECT journal.end_session($1)', [digest])
  }
  async edit(digest: string, expected: string, field: AccountField, value: string) {
    try {
      return (
        await this.first<{ ok: boolean }>('SELECT journal.edit_account($1,$2,$3,$4) AS ok', [
          digest,
          expected,
          field,
          value,
        ])
      ).ok
    } catch (error) {
      if ((error as { code?: string }).code === '23505') return false
      throw error
    }
  }
  async recover(login: string, proof: string, verifier: string) {
    return (
      await this.first<{ uid: string | null }>('SELECT journal.recover($1,$2,$3) AS uid', [
        login,
        proof,
        verifier,
      ])
    ).uid
  }
  forUser(user: Principal): DataStore {
    return new PgStore(this.pool, user)
  }
}

class PgStore implements DataStore {
  constructor(
    private pool: Pool,
    private user: Principal,
  ) {}
  // Both the ID in the WHERE clause and the independent RLS check must match.
  private async run<T>(fn: (client: PoolClient) => Promise<T>) {
    const c = await this.pool.connect()
    let discard = false
    try {
      await c.query('BEGIN')
      await c.query("SELECT set_config('journal.session',$1,true)", [this.user.digest])
      const value = await fn(c)
      await c.query('COMMIT')
      return value
    } catch (e) {
      try {
        await c.query('ROLLBACK')
      } catch {
        discard = true
      }
      throw e
    } finally {
      c.release(discard)
    }
  }
  private async get<K extends DocumentKind>(c: PoolClient, kind: K, lock = false) {
    const row = (
      await c.query<Document<K>>(
        `SELECT rev,body FROM journal.documents
     WHERE uid=$1 AND kind=$2` + (lock ? ' FOR UPDATE' : ''),
        [this.user.id, kind],
      )
    ).rows[0]
    if (!row) throw expired()
    return row
  }
  private async put(c: PoolClient, kind: DocumentKind, rev: number, body: unknown) {
    const encoded = JSON.stringify(body)
    if (Buffer.byteLength(encoded) > (this.user.owner ? 40 : 10) * 1024 * 1024)
      throw fault(413, 'Записи превышают размер резервной копии.')
    const result = await c.query(
      `UPDATE journal.documents SET rev=rev+1,body=$1::jsonb,updated_at=now()
      WHERE uid=$2 AND kind=$3 AND rev=$4`,
      [encoded, this.user.id, kind, rev],
    )
    if (result.rowCount !== 1) throw conflict()
  }
  read() {
    return this.run(async (c) => (await this.get(c, 'journal')).body)
  }
  status() {
    return this.run(async (c) => {
      const row = (
        await c.query<{ rev: number; lastSync: string | null }>(
          `SELECT rev::int AS rev,body->>'lastSync' AS "lastSync"
        FROM journal.documents WHERE uid=$1 AND kind='journal'`,
          [this.user.id],
        )
      ).rows[0]
      if (!row) throw expired()
      return row
    })
  }
  commit(expected: number | null, change: (draft: Db) => void, reason: Action = 'edit') {
    return this.run(async (c) => {
      const row = await this.get(c, 'journal', true)
      const rev = Number(row.rev)
      if (expected !== rev && !(expected === null && reason === 'sync')) throw conflict()
      const draft = row.body
      change(draft)
      draft.rev = rev + 1
      const next = validate(draft)
      const label = reason === 'edit' ? 'day-' + today() : 'before-' + reason + '-' + randomUUID()
      const snapshot = await c.query(
        `INSERT INTO journal.snapshots(uid,label,body)
        SELECT uid,$2,body FROM journal.documents WHERE uid=$1 AND kind='journal'
        ON CONFLICT(uid,label) DO NOTHING`,
        [this.user.id, label],
      )
      if (snapshot.rowCount) await c.query('SELECT journal.trim_snapshots()')
      await this.put(c, 'journal', rev, next)
      return next
    })
  }
  preference(kind: Setting) {
    return this.run(async (c) => {
      const row = await this.get(c, kind)
      return { rev: Number(row.rev), value: row.body }
    })
  }
  savePreference(kind: Setting, revision: number, data: unknown) {
    const clean = (kind === 'profile' ? profileSchema : dashboardSchema).safeParse(data)
    if (!clean.success) throw fault(400, 'Проверьте значения полей и формат настроек.')
    return this.run(async (c) => {
      const row = await this.get(c, kind, true)
      if (Number(row.rev) !== revision) throw settingsConflict()
      await this.put(c, kind, revision, clean.data)
      return { rev: revision + 1, value: clean.data }
    })
  }
}
