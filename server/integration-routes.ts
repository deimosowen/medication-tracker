import { z } from 'zod'
import type { ApiResponse } from '../shared/contracts.js'
import { day } from '../shared/model.js'
import { today } from '../shared/dates.js'
import { qualityFacts } from '../shared/quality.js'
import { requestQwen } from './qwen.js'
import type { loginSession } from './login-session.js'
import type { createSync } from './sync.js'
import { fail, json, requireRevision, type ApiRequest } from './http.js'

export const isIntegrationRoute = (p: string) =>
  p === '/api/sync' || p === '/api/cancel' || p === '/api/insights' || p.startsWith('/api/invitro/')

export async function integrationRoute(
  { req, res, path: p, send, store, owner }: ApiRequest,
  sync: ReturnType<typeof createSync>,
  viewer: ReturnType<typeof loginSession> | null,
  remote: boolean,
  bridge?: string,
) {
  if (req.method === 'GET' && p === '/api/sync') return send(res, 200, await sync.status(store, owner))
  if (!owner) throw fail('Это подключение недоступно для вашего аккаунта.', 403)
  if (req.method !== 'POST') throw fail('Метод не поддерживается', 405)
  if (p === '/api/sync') return send(res, 202, await sync.start(store, viewer))
  if (p === '/api/cancel') {
    sync.cancel()
    return send(res, 200, { ok: true } satisfies ApiResponse['cancel'])
  }
  if (viewer && /^\/api\/invitro\/(open|status|close)$/.test(p))
    return send(res, 200, viewer.handle(req, p.split('/').at(-1)!, sync.running()))
  if (p !== '/api/insights') throw fail('Не найдено', 404)
  if (remote) throw fail('Эта функция доступна в локальном приложении.', 403)
  const rev = requireRevision(req)
  const current = await store.read()
  if (rev !== current.rev) throw fail('Данные уже изменились. Обновите страницу.', 409)
  const input = z
    .strictObject({ day, imported: z.boolean(), morning: z.boolean() })
    .safeParse(await json(req))
  if (!input.success) throw fail('Выберите дату и параметры сравнения.')
  const facts = qualityFacts(current, input.data.day, today(), input.data)
  const focus = await requestQwen(bridge, facts)
  if (rev !== (await store.status()).rev)
    throw fail('Данные изменились во время анализа. Повторите разбор.', 409)
  return send(res, 200, { focus, facts } satisfies ApiResponse['insights'])
}
