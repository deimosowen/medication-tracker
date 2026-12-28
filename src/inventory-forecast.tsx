import { useMemo, useState } from 'react'
import { CalendarPlus } from 'lucide-react'
import { intakeLabel, kindTitle, parseNumber } from '../shared/model'
import { type StockInfo, balanceText, scenario } from '../shared/stock'
import { daysApart, fullDate, localDate, shortDate, validDay } from '../shared/dates'
import { Button, DateField, Field, LinkButton, Modal, Num } from './ui'
import { useApp } from './app-model'
import { fmt, inputNum } from './format'

export function Forecast({ s }: { s: StockInfo }) {
  const { open, nav } = useApp()
  const { shortage, missing, last, covered, total } = s.forecast
  const missingEntry = missing ? s.pending.find((e) => e.date === missing && e.amount == null) : null
  return (
    <div className="forecast">
      <div>
        <b>
          {shortage
            ? `Недостаточно на ${fullDate(shortage)}`
            : missing
              ? `Количество не указано · ${shortDate(missing)}`
              : last
                ? `Запаса хватит по ${fullDate(last)}`
                : 'Нет будущих приёмов'}
        </b>
        <small>
          {missing || shortage
            ? `Учтено до этой даты · ${covered} из ${total}.`
            : last
              ? `Все приёмы по плану · ${total}. Останется ${fmt(s.forecast.left)} ${s.drug.unit}.`
              : 'Добавьте план для прогноза по датам.'}
          {s.overdue.length > 0 && ` Без отметки в прошлом · ${s.overdue.length}.`}
        </small>
      </div>
      {missingEntry ? (
        <Button className="compact" onClick={() => open({ type: 'entry', entry: missingEntry })}>
          Уточнить
        </Button>
      ) : last || shortage ? (
        <LinkButton onClick={() => nav('calendar/' + (shortage ?? last))}>Календарь</LinkButton>
      ) : (
        <Button className="compact" onClick={() => open({ type: 'entry', drugId: s.drug.id, repeat: true })}>
          <CalendarPlus size={16} />
          План
        </Button>
      )}
    </div>
  )
}

export function CalculatorModal({ drugId }: { drugId: string }) {
  const { at, stocks, open } = useApp()
  const s = stocks.find((s) => s.drug.id === drugId)!
  const ref = s.pending[0]?.amount ? s.pending[0] : s.latest
  const [amount, setAmount] = useState(inputNum(ref?.amount)),
    [interval, setInterval] = useState(''),
    [from, setFrom] = useState(s.pending[0]?.date ?? at)
  const n = parseNumber(amount)
  const i = parseNumber(interval)
  const validInterval = interval === '' || (i != null && i >= 1 && i <= 366 && Number.isInteger(i))
  const result = useMemo(
    () =>
      n != null && n > 0 && n <= 1e9 && validInterval && validDay(from) && from >= at
        ? scenario(s.balances, n, from, i)
        : null,
    [s, n, from, at, i, validInterval],
  )
  return (
    <Modal
      title="На сколько хватит"
      sub={s.drug.name + ' · ' + s.physical + ' · ' + fmt(s.total) + ' ' + s.drug.unit}
    >
      <div className="modalContent stack">
        <div>
          <h3>По вашему расписанию</h3>
          <Forecast s={s} />
        </div>
        <div className="divider" />
        <div>
          <h3>Пробный расчёт</h3>
          <small>
            Поля ниже не меняют план и запас.{' '}
            {ref && n === ref.amount ? 'Количество взято из записи за ' + fullDate(ref.date) + '.' : ''}
          </small>
        </div>
        <div className="formGrid">
          <Field label="Расход за приём">
            <Num value={amount} onValue={setAmount} suffix={s.drug.unit} placeholder="Укажите расход" />
          </Field>
          <Field label="Интервал, дней">
            <input
              type="number"
              min="1"
              max="366"
              placeholder="Для расчёта даты"
              value={interval}
              onChange={(e) => setInterval(e.target.value)}
            />
          </Field>
          <DateField label="Первый приём" value={from} min={at} onValue={setFrom} />
          <div className="calcResult" aria-live="polite">
            {result ? (
              <>
                <b>
                  {result.limited ? '≥ ' : ''}
                  {fmt(result.count)} {intakeLabel(result.count)}
                </b>
                <small>
                  {result.last
                    ? 'По ' + localDate(result.last)
                    : result.count > 0
                      ? 'Без учёта интервала'
                      : 'Меньше одного приёма'}
                </small>
                {result.last && <small>Дней от начала · {daysApart(from, result.last) + 1}</small>}
              </>
            ) : (
              <small>Проверьте расход, дату и интервал от 1 до 366 дней.</small>
            )}
          </div>
        </div>
        {result && n != null && (
          <div className="calcBreakdown">
            {s.visible
              .filter((b) => b.left.gt(0))
              .map((b) => {
                const single = scenario([b], n, from)
                return (
                  <div key={b.lot.id}>
                    <span>
                      {kindTitle[b.pack.kind]} · {balanceText(b)}
                    </span>
                    <b>
                      {single?.limited ? '≥ ' : ''}
                      {single?.count} {intakeLabel(single?.count ?? 0)}
                    </b>
                  </div>
                )
              })}
            {result.waste > 0 && (
              <div>
                <span>Остатки одноразовых ампул</span>
                <b>
                  {fmt(result.waste)} {s.drug.unit}
                </b>
              </div>
            )}
          </div>
        )}
        <small>
          Партии по отдельности показаны на дату начала. Общий расчёт учитывает сроки годности по датам и
          целые ампулы. Это оценка расхода, без подбора дозы.
        </small>
      </div>
      <div className="modalFoot">
        <Button onClick={() => open(null)}>Закрыть</Button>
        <Button
          variant="primary"
          onClick={() => open({ type: 'entry', date: validDay(from) ? from : at, drugId, repeat: true })}
        >
          <CalendarPlus size={16} />К расписанию
        </Button>
      </div>
    </Modal>
  )
}
