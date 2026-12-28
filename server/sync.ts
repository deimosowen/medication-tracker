import type { SyncStatus } from '../shared/contracts.js'
import { mapCabinet, mergeCabinet } from '../shared/labs.js'
import { bridgeReady, requestResults } from './bridge.js'
import type { DataStore } from './database.js'
import { fail } from './http.js'

type Job = Pick<SyncStatus, 'running' | 'message' | 'error' | 'result'>
const idle: Job = { running: false, message: '', error: '', result: null }

// One browser profile belongs to the owner. Other accounts only see their
// own revision and timestamp, never this job's progress, results or errors.
export function createSync(bridge: string | undefined, remote: boolean, load = requestResults) {
  const job = { ...idle }
  let control: AbortController | undefined
  async function run(store: DataStore, dir: string) {
    control = new AbortController()
    Object.assign(job, { running: true, message: 'Открываю кабинет', error: '', result: null })
    try {
      const report = (msg: string) => {
        job.message = msg
      }
      const rows = mapCabinet(await load(dir, report, control.signal))
      if (control.signal.aborted) throw Error('Загрузка отменена')
      let result: Job['result'] = null
      await store.commit(
        null,
        (d) => {
          result = mergeCabinet(d, rows)
        },
        'sync',
      )
      job.result = result
      job.message = 'Результаты обновлены'
    } catch (e) {
      job.error = control.signal.aborted
        ? 'Загрузка отменена'
        : e instanceof Error && !('code' in e) && e.name !== 'ZodError'
          ? e.message
          : 'Сбой при обработке результатов. Проверьте подключение или загрузите бланк.'
      job.result = null
      job.message = ''
    } finally {
      control = undefined
      job.running = false
    }
  }

  function snapshot({ rev, lastSync }: Pick<SyncStatus, 'rev' | 'lastSync'>, owner: boolean): SyncStatus {
    return {
      ...(owner ? job : idle),
      rev,
      lastSync,
      docker: !!bridge && !remote,
      ready: owner && !!bridge && bridgeReady(bridge),
    }
  }

  return {
    running: () => job.running,
    cancel: () => control?.abort(),
    async status(store: DataStore, owner: boolean) {
      return snapshot(await store.status(), owner)
    },
    async start(store: DataStore, viewer?: { busy: () => boolean } | null) {
      // Read before starting. Never enqueue work on a failed status read.
      const state = await store.status()
      if (!bridge || (remote && !bridgeReady(bridge)))
        throw fail('Браузер ИНВИТРО пока не готов. Повторите через минуту.', 503)
      if (viewer?.busy()) throw fail('Сначала завершите вход в ИНВИТРО.', 409)
      if (!job.running) void run(store, bridge)
      return snapshot(state, true)
    },
  }
}
