import { useState } from 'react'
import { FileUp, LoaderCircle } from 'lucide-react'
import { type Lab, normalize } from '../shared/model'
import { parseRef, matchesLab, sameResult } from '../shared/labs'
import { type Mark, readTextPages } from '../shared/pdf'
import { DateField, Form, Hint, Modal, message, useApp } from './core'

async function readFile(file: File, labs: Lab[]) {
  if (file.size > 20 * 1024 * 1024) throw Error('Максимальный размер бланка — 20 МБ')
  const [pdf, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ])
  pdf.GlobalWorkerOptions.workerSrc = worker.default
  const task = pdf.getDocument({
    data: await file.arrayBuffer(),
    isEvalSupported: false,
    useSystemFonts: true,
    disableFontFace: true,
    stopAtErrors: true,
  })
  const pages: Mark[][] = []
  try {
    const doc = await task.promise
    if (doc.numPages > 60) throw Error('Загрузите файл до 60 страниц.')
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i)
      const items = (await page.getTextContent()).items
      pages.push(
        items.flatMap((t) =>
          'str' in t ? [{ text: t.str.trim(), x: t.transform[4], y: t.transform[5] }] : [],
        ),
      )
    }
  } catch {
    throw Error('Не удалось прочитать PDF. Проверьте, что бланк без пароля и содержит до 60 страниц.')
  } finally {
    await task.destroy()
  }
  return readTextPages(pages, labs)
}
export function PdfModal() {
  const { db, at, save } = useApp()
  const [progress, setProgress] = useState(false),
    [error, setError] = useState('')
  const [report, setReport] = useState<ReturnType<typeof readTextPages> | null>(null)
  const [exclude, setExclude] = useState<string[]>([])
  const fileChanged = async (f?: File) => {
    if (!f) return
    setProgress(true)
    setError('')
    setReport(null)
    setExclude([])
    try {
      setReport(await readFile(f, db.labs))
    } catch (e) {
      setError(message(e))
    } finally {
      setProgress(false)
    }
  }
  const normalized = (report?.rows ?? []).map((l) => ({
    ...l,
    date: report!.date,
    code: db.labs.find((g) => normalize(g.name) === normalize(l.name) && g.code)?.code ?? '',
  }))
  const dup = normalized.map((l, i) =>
    [...db.labs, ...normalized.slice(0, i).filter((x) => !exclude.includes(x.id))].find((x) =>
      matchesLab(x, l),
    ),
  )
  const differs = normalized.map((l, i) => dup[i] && !sameResult(dup[i]!, l))
  const selected = normalized.filter((l, i) => !exclude.includes(l.id) && !dup[i])
  const submit = () => {
    if (!selected.length || !report?.date) throw Error('Укажите дату и выберите новые строки')
    const visit = db.visits.find((v) => v.date === report.date)
    const labs = selected.map((l) => ({ ...l, ...parseRef(l.ref), visitId: visit?.id ?? null }))
    return save({ put: { labs } }, `Добавлено результатов · ${labs.length}`)
  }
  return (
    <Modal
      title="Импорт бланка ИНВИТРО"
      size={report ? 'huge' : ''}
      sub="PDF разбирается в этом браузере. Сам файл не сохраняется."
    >
      <Form
        onSave={submit}
        submit={report ? 'Добавить · ' + selected.length : 'Добавить'}
        disabled={!selected.length || progress}
      >
        <label className="upload">
          <FileUp />
          <span>
            <b>Выберите PDF с текстом</b>
            <small>Один заказ, до 20 МБ. Сканы без текста не поддерживаются.</small>
          </span>
          <input type="file" accept=".pdf" onChange={(e) => void fileChanged(e.target.files?.[0])} />
        </label>
        {progress && (
          <div className="inlineInfo">
            <LoaderCircle className="spin" />
            Читаю бланк…
          </div>
        )}
        {error && <Hint tone="warn">{error}</Hint>}
        {report && (
          <>
            <Hint tone="warn">
              Сверьте с оригиналом названия, значения, единицы и референсы. Распознавание может пропустить
              строки. {report.missingPages > 0 ? 'Без таблицы страниц — ' + report.missingPages + '. ' : ''}
              {report.ambiguous > 0 ? 'Не разобрано строк — ' + report.ambiguous + '. ' : ''}Совпадений,
              исключённых из импорта — {dup.filter(Boolean).length}.
            </Hint>
            {differs.some(Boolean) && (
              <Hint tone="warn">
                В журнале есть совпадения с другим значением. Эти строки исключены. Сверьте номер заказа и
                дату, затем проверьте исходные результаты.
              </Hint>
            )}
            <DateField
              label="Дата взятия образца"
              max={at}
              value={report.date}
              onValue={(date) => setReport({ ...report, date })}
            />
            <div className="pdfGrid">
              {report.rows.map((l, i) => (
                <div key={l.id} className={dup[i] ? 'duplicate' : ''}>
                  <input
                    type="checkbox"
                    aria-label="Включить строку"
                    disabled={!!dup[i]}
                    checked={!dup[i] && !exclude.includes(l.id)}
                    onChange={(e) =>
                      setExclude(e.target.checked ? exclude.filter((x) => x !== l.id) : [...exclude, l.id])
                    }
                  />
                  {(['name', 'value', 'unit', 'ref'] as const).map((field, k) => (
                    <label key={field}>
                      <small>{['Показатель', 'Значение', 'Единица', 'Референс'][k]}</small>
                      <input
                        value={l[field]}
                        onChange={(e) =>
                          setReport({
                            ...report,
                            rows: report.rows.map((r) => (r === l ? { ...r, [field]: e.target.value } : r)),
                          })
                        }
                      />
                    </label>
                  ))}
                  <small>
                    {differs[i]
                      ? 'В журнале ' + dup[i]?.value
                      : dup[i]
                        ? 'Уже есть'
                        : l.flag
                          ? 'Отметка *'
                          : ''}
                  </small>
                </div>
              ))}
            </div>
          </>
        )}
      </Form>
    </Modal>
  )
}
