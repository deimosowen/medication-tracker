import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Change, type Db } from '../shared/model'
import { groupLabs } from '../shared/labs'
import { stockInfo } from '../shared/stock'
import { api } from './api'
import { type ModalState, type Model } from './app-model'
import { message } from './format'
import { useSync } from './use-sync'

type Dialog = { modal: ModalState; snapshot: Db | null }
type Notice = { s: string; reverse?: Change; rev?: number }

export function useJournal(at: string) {
  const [latest, setLatest] = useState<Db | null>(null)
  const [dialog, setDialog] = useState<Dialog | null>(null)
  const [loadError, setLoadError] = useState('')
  const [saving, setSaving] = useState(false)
  const writing = useRef(false)
  const [notice, setNotice] = useState<Notice | null>(null)
  const toast = useCallback((s: string) => setNotice({ s }), [])
  const { status, start, cancel } = useSync(toast)

  // A draft owns its original snapshot, including the revision used by POST /change.
  // Refreshes can update the underlying journal without rebasing an open form.
  const db = dialog?.snapshot ?? latest
  const modal = dialog?.modal ?? null
  const open = useCallback(
    (modal: ModalState | null) => {
      setDialog(modal ? { modal, snapshot: modal.type === 'sync' ? null : db } : null)
    },
    [db],
  )
  const close = useCallback(() => {
    // A delayed response must not dismiss a different dialog opened in the meantime.
    setDialog((current) => (current === dialog ? null : current))
  }, [dialog])

  const publish = useCallback((data: Db) => {
    setLatest((prev) => (prev && prev.rev >= data.rev ? prev : data))
    setLoadError('')
  }, [])
  const reload = useCallback(async () => {
    try {
      publish(await api('data'))
    } catch (e) {
      setLoadError(message(e))
    }
  }, [publish])
  useEffect(() => {
    void reload()
  }, [reload])
  useEffect(() => {
    if (!latest || !status || status.rev <= latest.rev || dialog?.snapshot || saving) return
    if (!loadError) {
      void reload()
      return
    }
    // Retry even if polling keeps reporting the same remote revision.
    const timer = window.setInterval(reload, 12000)
    return () => clearInterval(timer)
  }, [status?.rev, latest?.rev, dialog, saving, loadError, reload])

  const accept = (data: Db, text?: string) => {
    publish(data)
    close()
    if (text) toast(text)
  }
  const save: Model['save'] = async (changes, s = 'Сохранено', reverse) => {
    if (!db) throw Error('Журнал ещё загружается.')
    if (writing.current) throw Error('Дождитесь сохранения предыдущего изменения и попробуйте ещё раз.')
    writing.current = true
    setSaving(true)
    try {
      const data = await api('change', { body: changes, rev: db.rev })
      accept(data)
      // A quick action may have completed while a different entry form was opening.
      // Only our own single-row update can advance this draft, never a background GET.
      const rows = changes.put?.entries
      if (
        dialog === null &&
        rows?.length === 1 &&
        Object.keys(changes.put!).length === 1 &&
        !changes.remove &&
        data.rev === db.rev + 1
      ) {
        setDialog((current) => {
          if (current?.snapshot !== db || current.modal.type !== 'entry') return current
          const edited = current.modal.entry
          if (!edited || edited.id === rows[0].id) return current
          return { ...current, snapshot: data }
        })
      }
      setNotice({ s, reverse, rev: data.rev })
    } finally {
      writing.current = false
      setSaving(false)
    }
  }
  const sync = async () => {
    open({ type: 'sync' })
    await start()
  }
  useEffect(() => {
    if (!notice) return
    const t = window.setTimeout(() => setNotice(null), notice.reverse ? 7000 : 3600)
    return () => clearTimeout(t)
  }, [notice])

  const byId = useMemo(() => new Map(db?.drugs.map((d) => [d.id, d])), [db])
  const stocks = useMemo(
    () =>
      db
        ? db.drugs
            .map((d) => stockInfo(db, d, at))
            .sort(
              (a, b) =>
                Number(!!b.balances.length) - Number(!!a.balances.length) ||
                (b.latest?.date ?? '').localeCompare(a.latest?.date ?? ''),
            )
        : [],
    [db, at],
  )
  const groups = useMemo(() => groupLabs(db?.labs ?? []), [db])
  return {
    db,
    byId,
    stocks,
    groups,
    loadError,
    reload,
    open,
    close,
    modal,
    save,
    saving,
    accept,
    toast,
    notice,
    setNotice,
    sync,
    cancel,
    status,
  }
}
