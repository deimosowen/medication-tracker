import type { ApiResponse, GetRoute, PostOptions, Revision, Settings } from '../shared/contracts'
import type { Versioned } from '../shared/preferences'
import { sessionContext, signedIn, remote, refreshSession } from './session'

type Writes = PostOptions<File>

// Preserve the specific document type inside usePreferences<K>, including on writes.
export function api<P extends keyof Settings>(
  url: P,
  options?: Revision<Settings[NoInfer<P>]>,
): Promise<Versioned<Settings[P]>>
export function api<P extends GetRoute>(url: P): Promise<ApiResponse[P]>
export function api<P extends keyof Writes>(url: P, options: Writes[NoInfer<P>]): Promise<ApiResponse[P]>
export async function api(url: keyof ApiResponse, options?: Writes[keyof Writes]): Promise<unknown> {
  const { body, rev, file } = options ?? {}
  let response: Response
  try {
    response = await fetch('/api/' + url, {
      method: file || body !== undefined ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        'X-Medlog': 'local',
        ...(sessionContext ? { 'X-Journal-Context': sessionContext } : {}),
        ...(rev != null ? { 'X-Revision': String(rev) } : {}),
        ...(!file && body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: file ?? (body === undefined ? undefined : JSON.stringify(body)),
    })
  } catch {
    throw Error(
      remote
        ? 'Нет связи с журналом. Проверьте подключение к интернету.'
        : 'Нет связи с приложением. Проверьте Docker или запустите start.bat.',
    )
  }
  if (signedIn && response.status === 401) {
    refreshSession()
    throw Error('Войдите снова.')
  }
  const result: unknown = await response.json().catch(() => null)
  if (!response.ok || !result) {
    const reason = typeof result === 'object' && result && 'error' in result ? result.error : null
    throw Error(reason ? String(reason) : 'Не удалось получить данные')
  }
  return result
}
