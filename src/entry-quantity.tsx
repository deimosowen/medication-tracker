import { useState } from 'react'
import { ArrowLeftRight } from 'lucide-react'
import { Decimal } from 'decimal.js'
import { type Drug, type Entry, type Pack, parseNumber, physicalUnit } from '../shared/model'
import { type Balance, type StockInfo } from '../shared/stock'
import { fullDate } from '../shared/dates'
import { Field, Num } from './ui'
import { fmt, inputNum, numeric, cx } from './format'

type Options = {
  drug?: Drug
  stock?: StockInfo
  catalog: Pack[]
  current: Balance[]
  batch: string
  initial?: number | null
}

export function useEntryQuantity({ drug, stock, catalog, current, batch, initial }: Options) {
  const [amount, setAmount] = useState(inputNum(initial))
  const [conversionError, setConversionError] = useState('')
  const [measure, setMeasure] = useState<'base' | 'physical'>('base')
  const choices = current.filter((b) => !batch || b.lot.id === batch)
  const packs =
    drug && !stock?.balances.length ? catalog.filter((p) => p.drugId === drug.id && !p.archived) : []
  const pack = choices[0]?.pack ?? (packs.length === 1 ? packs[0] : undefined)
  const physical = pack ? physicalUnit[pack.kind] : ''
  const convertible =
    pack &&
    physical.replace(/\.$/, '') !== drug?.unit &&
    choices.every((b) => b.pack.strength === pack.strength && physicalUnit[b.pack.kind] === physical)

  const inPieces = !!convertible && measure === 'physical'
  const amountInput = parseNumber(amount)
  const amountN =
    amountInput != null && inPieces ? new Decimal(amountInput).mul(pack!.strength).toNumber() : amountInput
  const altAmount =
    convertible && amountInput != null
      ? inPieces
        ? new Decimal(amountInput).times(pack.strength)
        : new Decimal(amountInput).div(pack.strength)
      : null
  const exact = altAmount === null || (altAmount.decimalPlaces() <= 6 && altAmount.abs().lte(1e9))
  const altText = altAmount === null ? '' : inputNum(altAmount.toDecimalPlaces(6).toNumber())
  const baseValue = inPieces ? altText : amount
  const volumeValue = inPieces ? amount : altText
  const changeQuantity = (v: string, unit: 'base' | 'physical') => {
    setConversionError('')
    setMeasure(unit)
    setAmount(v)
  }
  const keepBase = () => {
    if (measure === 'base') return true
    if (!convertible || !exact || (amount.trim() && amountInput === null)) {
      setConversionError('Проверьте количество. Для смены партии или даты нужен точный пересчёт.')
      return false
    }
    changeQuantity(baseValue, 'base')
    return true
  }
  const quantityForSave = () => {
    const raw = numeric(amount, 'empty')
    if (measure === 'physical' && !convertible)
      throw Error(
        'Для этой даты нет однозначного размера упаковки. Выберите партию или введите количество в единицах препарата.',
      )
    if (inPieces && !exact)
      throw Error(
        'Для записи нужно точное количество в базовых единицах. Проверьте объём или введите количество напрямую.',
      )
    return raw == null ? null : inPieces ? numeric(baseValue) : raw
  }
  return {
    amountN,
    keepBase,
    changeQuantity,
    quantityForSave,
    ambiguous: choices.length > 1 && !convertible && physical.replace(/\.$/, '') !== drug?.unit,
    inPieces,
    exact,
    baseValue,
    volumeValue,
    physical,
    conversionError,
    pack: convertible ? pack : undefined,
    fromCatalog: packs.length === 1,
    unit: drug?.unit,
  }
}

export function QuantityFields({
  quantity,
  recent,
  required,
}: {
  quantity: ReturnType<typeof useEntryQuantity>
  recent: Entry[]
  required: boolean
}) {
  const {
    amountN,
    changeQuantity,
    inPieces,
    exact,
    baseValue,
    volumeValue,
    physical,
    conversionError,
    pack,
    fromCatalog,
    unit,
  } = quantity
  const [showHistory, setShowHistory] = useState(false)
  return (
    <div className="doseWorkspace">
      {recent.length > 0 && (
        <div className="amountHistory">
          <div className="quickTitle">
            <h3>Из прошлых записей</h3>
            {recent.length > 2 && (
              <button type="button" className="link" onClick={() => setShowHistory(!showHistory)}>
                {showHistory ? 'Свернуть' : 'Все варианты'}
              </button>
            )}
          </div>
          <div className="historyPills">
            {recent.slice(0, showHistory ? 4 : 2).map((e) => (
              <button
                type="button"
                key={e.id}
                aria-pressed={e.amount === amountN}
                onClick={() => changeQuantity(inputNum(e.amount), 'base')}
              >
                <b>
                  {fmt(e.amount)} {unit}
                </b>
                {pack && new Decimal(e.amount!).div(pack.strength).decimalPlaces() <= 6 && (
                  <span>
                    {' '}
                    · {fmt(new Decimal(e.amount!).div(pack.strength).toNumber())} {physical}
                  </span>
                )}
                <small>{fullDate(e.date)}</small>
              </button>
            ))}
          </div>
        </div>
      )}
      <div className={cx('doseFields', !!pack && 'converted')}>
        <Field label={'Количество' + (inPieces && !exact ? ' ≈' : '')}>
          <Num
            id="entry-qty"
            aria-label="Количество"
            value={baseValue}
            onValue={(v) => changeQuantity(v, 'base')}
            onFocus={(e) => e.target.select()}
            placeholder="Не указано"
            suffix={unit}
            required={required && !inPieces}
          />
        </Field>
        {pack && (
          <>
            <ArrowLeftRight size={19} aria-hidden />
            <Field
              label={
                (physical === 'мл' ? 'Объём' : physical === 'табл.' ? 'Таблеток' : 'Штук') +
                (!exact && !inPieces ? ' ≈' : '')
              }
            >
              <Num
                id="entry-volume"
                value={volumeValue}
                onValue={(v) => changeQuantity(v, 'physical')}
                onFocus={(e) => e.target.select()}
                placeholder="Не указано"
                suffix={physical}
                required={required && inPieces}
              />
            </Field>
          </>
        )}
      </div>
      {pack && (
        <small className="strengthNote">
          {fromCatalog ? 'По упаковке из справочника' : physical === 'мл' ? 'Концентрация' : 'Содержание'} ·{' '}
          {fmt(pack.strength)} {unit}/{physical}
          {!exact && !inPieces
            ? ' · Объём показан приблизительно. Исходное количество сохранится точно.'
            : ''}
        </small>
      )}
      {inPieces && !exact && (
        <small className="red" role="alert">
          Пересчёт выходит за допустимую точность. Уточните количество.
        </small>
      )}
      {conversionError && (
        <small className="red" role="alert">
          {conversionError}
        </small>
      )}
    </div>
  )
}
