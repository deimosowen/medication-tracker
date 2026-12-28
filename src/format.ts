import { journalZone } from './instance'
import { type Drug, amountText, parseNumber } from '../shared/model'

export const colors = [
  '#3568ec',
  '#008e79',
  '#8661cf',
  '#d97732',
  '#c15372',
  '#1584ad',
  '#56648f',
  '#9a7037',
  '#777e30',
  '#b65c98',
]
export const accent = (d: Drug) => colors[d.color] ?? colors[0]
export const styleFor = (d: Drug) => ({ '--accent': accent(d) }) as React.CSSProperties
export const cx = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
export function timeStamp(iso: string | null) {
  return iso
    ? new Date(iso).toLocaleString('ru-RU', {
        timeZone: journalZone,
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'Ещё нет обновлений'
}
export const fmt = (n: number | null) => amountText(n).replaceAll(' ', ' ')
export const inputNum = (v: number | null | undefined) => (v == null ? '' : String(v).replace('.', ','))
export function numeric(v: string, mode: 'positive' | 'empty' | 'zero' | 'any' = 'positive') {
  if (!v.trim() && (mode === 'empty' || mode === 'any')) return null
  const n = parseNumber(v)
  if (n == null || (mode !== 'any' && (n < 0 || (n === 0 && mode !== 'zero'))))
    throw Error('Проверьте количество. Используйте цифры и десятичную запятую.')
  if (Math.abs(n) > 1e9 || Math.abs(n * 1e6 - Math.round(n * 1e6)) > 0.00001)
    throw Error('Укажите число до миллиарда с точностью до шести знаков.')
  return n
}
export const positive = (s: string) => numeric(s)!
export const nonnegative = (s: string) => numeric(s, 'zero')!
export const message = (e: unknown) => (e instanceof Error ? e.message : 'Не удалось сохранить')

export const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']
