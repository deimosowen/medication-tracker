import type { ApiResponse } from '../shared/contracts.js'
import type { Change } from '../shared/model.js'
import { changeDb, validate } from './store.js'
import { applySheet, type readSheet } from './sheet.js'
import { fail, json, read, requireRevision, type ApiRequest } from './http.js'

export async function journalRoute(
  { req, res, path: p, url, send, store, owner }: ApiRequest,
  inspectSheet: typeof readSheet,
  syncing: boolean,
) {
  if (req.method === 'GET' && p === '/api/data') return send(res, 200, await store.read())
  if (p === '/api/profile' || p === '/api/overview') {
    const kind = p === '/api/profile' ? 'profile' : 'overview'
    if (req.method === 'GET') return send(res, 200, await store.preference(kind))
    if (req.method !== 'POST') throw fail('Метод не поддерживается', 405)
    const revision = req.headers['x-revision']
    if (typeof revision !== 'string' || !/^\d+$/.test(revision)) throw fail('Не указана версия настроек', 409)
    const input = await json(req, p === '/api/profile' ? 8192 : 1024 * 1024)
    return send(res, 200, await store.savePreference(kind, Number(revision), input))
  }
  if (req.method !== 'POST') throw fail('Метод не поддерживается', 405)
  const rev = requireRevision(req)
  if (p === '/api/change') {
    const command = (await json(req, (owner ? 40 : 3) * 1024 * 1024)) as Change
    return send(res, 200, await store.commit(rev, (d) => changeDb(d, command)))
  }
  if (p === '/api/restore') {
    if (owner && syncing) throw fail('Дождитесь загрузки анализов или отмените её')
    const imported = validate(await json(req, (owner ? 40 : 10) * 1024 * 1024))
    return send(res, 200, await store.commit(rev, (d) => Object.assign(d, imported), 'restore'))
  }
  if (p === '/api/sheet') {
    const buf = await read(req, 8 * 1024 * 1024)
    const current = await store.read()
    if (current.rev !== rev) throw fail('Данные уже изменились. Обновите страницу.', 409)
    const changes = await inspectSheet(buf, current)
    if (url.searchParams.get('save') === 'yes') {
      return send(res, 200, await store.commit(rev, (d) => applySheet(d, changes), 'sheet'))
    }
    return send(res, 200, {
      drugs: changes.drugs.map((d) => d.name),
      entries: changes.entries.length,
      visits: changes.visits.length,
      skipped: changes.skipped,
      conflicts: changes.conflicts.slice(0, 100),
      unrecognized: changes.unrecognized.slice(0, 100),
      dates: changes.dates,
      samples: changes.entries.slice(-8).map((e) => ({
        date: e.date,
        name: [...changes.drugs, ...current.drugs].find((d) => d.id === e.drugId)?.name,
        source: e.source,
      })),
    } satisfies ApiResponse['sheet'])
  }
  throw fail('Не найдено', 404)
}
