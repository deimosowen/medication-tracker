import { useCallback, useEffect, useRef, useState } from 'react'
import { type SyncStatus } from '../shared/contracts'
import { api } from './api'
import { message } from './format'

export function useSync(toast: (text: string) => void) {
  const [status, setStatus] = useState<SyncStatus | null>(null)
  const pollTimer = useRef<number>(0)
  const pollId = useRef(0)
  const notified = useRef(false)
  const publish = useCallback((next: SyncStatus) => {
    // Identical status checks should not rerender every screen that reads the journal.
    setStatus((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next))
  }, [])

  const poll = useCallback(async () => {
    clearTimeout(pollTimer.current)
    const request = ++pollId.current
    let next = 12000
    try {
      const result = await api('sync')
      if (request !== pollId.current) return
      publish(result)
      if (result.running) {
        next = 850
        notified.current = true
      } else if (notified.current) {
        notified.current = false
        if (result.result) toast(`ИНВИТРО · новых ${result.result.added}, изменено ${result.result.updated}`)
        else if (result.error) toast(result.error)
      }
    } catch {
      next = 8000
    }
    if (request === pollId.current) pollTimer.current = window.setTimeout(poll, next)
  }, [toast, publish])

  useEffect(() => {
    void poll()
    const focus = () => {
      if (!document.hidden) void poll()
    }
    document.addEventListener('visibilitychange', focus)
    return () => {
      pollId.current++
      clearTimeout(pollTimer.current)
      document.removeEventListener('visibilitychange', focus)
    }
  }, [poll])

  const start = async () => {
    if (status?.running) return
    try {
      publish(await api('sync', { body: {} }))
      notified.current = true
      void poll()
    } catch (e) {
      toast(message(e))
    }
  }
  const cancel = async () => {
    try {
      await api('cancel', { body: {} })
      void poll()
    } catch (e) {
      toast(message(e))
    }
  }
  return { status, start, cancel }
}
