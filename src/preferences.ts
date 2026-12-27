import { useCallback, useEffect, useRef, useState } from 'react'
import { type Dashboard, type Profile, type Versioned } from '../shared/preferences'
import { api, message } from './core'

type Settings = { profile: Profile; overview: Dashboard }

export function usePreferences<K extends keyof Settings>(path: K, refreshOnFocus = false) {
  type Snapshot = Versioned<Settings[K]>
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)
  const serial = useRef(0)
  const writing = useRef(false)
  const loaded = useRef(false)
  const reload = useCallback(async () => {
    if (writing.current) return
    const n = ++serial.current
    try {
      const current = await api<Snapshot>(path)
      if (n !== serial.current) return
      loaded.current = true
      setSnapshot(current)
      setProblem('')
    } catch (e) {
      if (n === serial.current) setProblem(message(e))
    }
  }, [path])
  useEffect(() => {
    void reload()
    return () => {
      ++serial.current
    }
  }, [reload])
  useEffect(() => {
    // Never let a delayed focus refresh rebase an open form onto newer settings.
    if (!refreshOnFocus) {
      if (loaded.current) ++serial.current
      return
    }
    const onFocus = () => {
      if (!document.hidden) void reload()
    }
    window.addEventListener('focus', onFocus)
    document.addEventListener('visibilitychange', onFocus)
    return () => {
      window.removeEventListener('focus', onFocus)
      document.removeEventListener('visibilitychange', onFocus)
    }
  }, [refreshOnFocus, reload])
  async function save(value: Settings[K], rev: number) {
    if (writing.current) throw Error('Сохранение уже выполняется')
    writing.current = true
    ++serial.current
    setBusy(true)
    try {
      const data = await api<Snapshot>(path, { body: value, rev })
      setProblem('')
      setSnapshot(data)
      return data
    } finally {
      setBusy(false)
      writing.current = false
    }
  }
  return { snapshot, problem, busy, reload, save }
}
