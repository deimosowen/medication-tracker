import {
  Check,
  ChevronRight,
  CircleCheck,
  Clock3,
  FlaskConical,
  History,
  Minus,
  NotebookPen,
  Pencil,
  RotateCcw,
  SkipForward,
} from 'lucide-react'
import { type Entry, formTitle, plural, titles } from '../shared/model'
import { shortDate } from '../shared/dates'
import { doseLabel } from './quick'
import { DrugIcon, IconButton, Button } from './ui'
import { useApp } from './app-model'
import { cx, message } from './format'

export function EntryLine({
  e,
  showDate = false,
  agenda = false,
}: {
  e: Entry
  showDate?: boolean
  agenda?: boolean
}) {
  const { byId, open, save, saving, toast, at, db, stocks } = useApp()
  const d = byId.get(e.drugId)!
  const dose = doseLabel(
    stocks.find((s) => s.drug.id === d.id)!,
    e,
  )
  const edit = () => open({ type: 'entry', entry: e })
  const quick = async (state: Entry['state']) => {
    const row = { ...e, state, debit: false }
    try {
      await save(
        { put: { entries: [row] } },
        state === 'skipped' ? 'Пропущено без списания' : 'Отметка снята',
        { put: { entries: [e] } },
      )
    } catch (err) {
      toast(message(err))
    }
  }
  return (
    <div className={cx('entryLine', e.state)}>
      <button type="button" className="entryMain" onClick={edit} title="Изменить запись">
        {agenda && (
          <span className="agendaTime">{e.time || <Clock3 size={16} aria-label="Без времени" />}</span>
        )}
        <DrugIcon drug={d} size={agenda ? 40 : 42} />
        <span className="entryInfo">
          <b>
            {d.name}
            {agenda && e.time && <time className="agendaInlineTime">{e.time}</time>}
          </b>
          <small>
            {[showDate ? shortDate(e.date) : '', agenda ? '' : e.time, agenda ? '' : formTitle[d.form], dose]
              .filter(Boolean)
              .join(' · ')}
          </small>
          {(e.site || e.note) && (
            <span className="entryNote">{[e.site, e.note].filter(Boolean).join(' · ')}</span>
          )}
        </span>
      </button>
      <div className="rowActions">
        {e.state === 'planned' ? (
          <>
            {e.date <= at ? (
              <Button
                className="compact"
                variant="success"
                onClick={() => open({ type: 'entry', action: 'done', entry: e })}
              >
                <Check size={16} />
                Отметить
              </Button>
            ) : e.amount == null ? (
              <Button className="compact" variant="light" onClick={edit}>
                Указать количество
              </Button>
            ) : (
              <span className="stateBadge planned">
                <Clock3 size={15} />
                По плану
              </span>
            )}
            <button
              type="button"
              className="skipButton"
              disabled={saving}
              aria-label={`Пропустить · ${d.name}`}
              onClick={() => void quick('skipped')}
            >
              <SkipForward size={15} />
              Пропустить
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={cx('stateBadge', e.state)}
              onClick={edit}
              title={
                e.debit
                  ? 'Списано из запаса'
                  : e.state === 'done' && e.date === db.asOf
                    ? 'Уже учтено в начальном остатке'
                    : 'Без списания'
              }
            >
              {e.state === 'done' ? (
                <CircleCheck size={15} />
              ) : e.state === 'skipped' ? (
                <Minus size={15} />
              ) : (
                <History size={15} />
              )}
              {titles[e.state]}
            </button>
            {e.state === 'skipped' ? (
              <IconButton title="Вернуть в план" disabled={saving} onClick={() => void quick('planned')}>
                <RotateCcw size={16} />
              </IconButton>
            ) : null}
          </>
        )}
        <IconButton title={`Изменить · ${d.name}`} onClick={edit}>
          <Pencil size={15} />
        </IconButton>
      </div>
    </div>
  )
}
export function DayEvents({ short = false, date }: { short?: boolean; date?: string }) {
  const { db, day: chosen, open, nav } = useApp()
  const day = date ?? chosen
  const labs = db.labs.filter((l) => l.date === day)
  const visit = db.visits.find((v) => v.date === day)
  const notes = db.notes.filter((n) => n.date === day)
  return (
    <>
      {(visit || labs.length > 0) && (
        <button type="button" className="detailLink labLine" onClick={() => nav('labs/day-' + day)}>
          <FlaskConical size={18} />
          <span>
            Анализы ·{' '}
            {labs.length
              ? `${labs.length} ${plural(labs.length, ['результат', 'результата', 'результатов'])}`
              : 'отметка в календаре'}
          </span>
          <ChevronRight size={17} />
        </button>
      )}
      {notes.map((n) => (
        <button
          type="button"
          key={n.id}
          className="detailLink"
          onClick={() => open({ type: 'note', note: n })}
        >
          <NotebookPen size={17} />
          <span>
            {[
              n.time,
              n.note,
              n.weight && n.weight + ' кг',
              n.sys && n.sys + '/' + n.dia,
              n.pulse && n.pulse + ' уд/мин',
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <ChevronRight size={17} />
        </button>
      ))}
      {!short && (
        <div className="inlineLinks">
          <button type="button" className="link" onClick={() => open({ type: 'visit', date: day, visit })}>
            <FlaskConical size={15} />
            {visit ? 'Отметка об анализах' : 'Добавить анализы'}
          </button>
          <button type="button" className="link" onClick={() => open({ type: 'note', date: day })}>
            <NotebookPen size={15} />
            Запись в дневник
          </button>
        </div>
      )}
    </>
  )
}
