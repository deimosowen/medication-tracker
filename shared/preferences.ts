import { z } from 'zod'
import { today, validDay } from './dates.js'

const part = z
  .string()
  .trim()
  .max(100, 'До 100 символов в каждом поле имени')
  .refine((s) => !/[\x00-\x1f\x7f]/.test(s), 'Уберите переносы строк и служебные символы')

export const profileSchema = z.strictObject({
  lastName: part,
  firstName: part,
  middleName: part,
  birthDate: z
    .string()
    .refine((value) => !value || (validDay(value) && value <= today()), 'Проверьте дату рождения'),
  email: z
    .string()
    .trim()
    .max(254, 'Слишком длинный адрес')
    .refine(
      (value) => !value || /^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/u.test(value),
      'Проверьте адрес электронной почты',
    ),
  phone: z
    .string()
    .trim()
    .max(32, 'Слишком длинный номер')
    .refine(
      (value) => !value || (/^\+?[\d ()-]+$/.test(value) && /^\d{6,15}$/.test(value.replace(/\D/g, ''))),
      'Укажите номер телефона с кодом города или страны',
    ),
})
export type Profile = z.infer<typeof profileSchema>
export const blankProfile: Profile = {
  lastName: '',
  firstName: '',
  middleName: '',
  birthDate: '',
  email: '',
  phone: '',
}

// A null selection follows the latest visit. An explicit list preserves the chosen order.
export const dashboardSchema = z.strictObject({
  indicators: z
    .array(z.string().min(1).max(4000))
    .refine((keys) => new Set(keys).size === keys.length, 'Уберите повторяющиеся показатели')
    .nullable(),
  showLevel: z.boolean().nullable(),
})
export type Dashboard = z.infer<typeof dashboardSchema>
export const defaultDashboard: Dashboard = { indicators: null, showLevel: null }
export type Versioned<T> = { rev: number; value: T }
