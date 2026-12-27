import type { FormKind } from './auth-page.js'
import { createVerifier, match, suitable } from './credentials.js'
import type { Accounts, Principal } from './database.js'
import { mailAddress, validTicket, type MailService } from './mail.js'
import type { ServerResponse } from 'node:http'
import type { PageOptions } from './auth-page.js'

export const mailStart = { register: 'signup', forgot: 'reset', email: 'bind' } as const
export const mailFinish = { verify: 'signup', reset: 'reset', 'verify-email': 'bind' } as const
export type MailForm = keyof typeof mailStart | keyof typeof mailFinish
export function isMailForm(route: string): route is MailForm {
  return Object.hasOwn(mailStart, route) || Object.hasOwn(mailFinish, route)
}
const finishPage = { signup: 'verify', reset: 'reset', bind: 'verify-email' } as const
const startPage = { signup: 'register', reset: 'forgot', bind: 'email' } as const
type Dependencies = {
  mail: MailService
  accounts: Accounts
  res: ServerResponse
  user: Principal | null
  page: (res: ServerResponse, kind: FormKind, status: number, options: Partial<PageOptions>) => boolean
  redirect: (res: ServerResponse, to: string, token?: string) => boolean
  forget: (uid: string) => void
  signIn: (id: string, verifier: string) => Promise<boolean>
  limited: { attempts: number; registrations: number; letters: number }
}
export async function mailPost(route: MailForm, form: URLSearchParams, helpers: Dependencies) {
  const { mail, accounts, res, user, page, redirect, forget, signIn, limited } = helpers
  const email = mailAddress(form.get('email') ?? '')
  const ticket = form.get('ticket') ?? ''
  const fail = (message: string, status = 400, kind: FormKind = route) => {
    return page(res, kind, status, {
      email,
      context: user?.context,
      ticket: validTicket(ticket) ? ticket : '',
      message,
    })
  }
  if (Object.hasOwn(mailStart, route)) {
    const action = mailStart[route as keyof typeof mailStart]
    if (!email) return fail('Проверьте адрес электронной почты.')
    if (limited.letters >= 10) return fail('Слишком много писем. Подождите 15 минут.', 429)
    limited.letters++
    let previous: string | undefined
    if (action === 'bind') {
      const found = user && (await accounts.credentials(user.login))
      if (!user || found?.id !== user.id || !(await match(form.get('current') ?? '', found.verifier))) {
        limited.attempts++
        return fail('Текущий пароль не подходит.', 401)
      }
      previous = found.verifier
    }
    const result = await mail.issue(action, email, user?.digest, previous)
    if (result.status === 'offline')
      return fail('Почта временно недоступна. Попробуйте позже или используйте резервный код.', 503)
    if (result.status === 'expired') return fail('Сеанс изменился. Откройте настройки заново.', 409)
    if (result.status === 'unavailable')
      return fail('Этот адрес уже используется. Проверьте почту или введите другой адрес.', 409)
    return page(res, finishPage[action], 200, { email, ticket: result.ticket, context: user?.context })
  }
  const action = mailFinish[route as keyof typeof mailFinish]
  if (!validTicket(ticket)) return fail('Запросите новый код.', 400, startPage[action])
  const code = form.get('otp') ?? ''
  if (!/^[0-9]{8}$/.test(code.replace(/[\s-]/g, ''))) return fail('Введите восемь цифр из письма.')
  let verifier: string | undefined
  if (action !== 'bind') {
    const password = form.get('password') ?? ''
    if (!suitable(password)) return fail('Пароль должен содержать от 15 до 128 символов.')
    if (password !== form.get('confirm')) return fail('Пароли не совпадают.')
    verifier = await createVerifier(password)
  }
  const id = await mail.confirm(action, ticket, code, user?.digest, verifier)
  if (!id) {
    limited.attempts++
    return fail('Код неверный или срок действия истёк. Проверьте цифры или запросите новый код.')
  }
  if (action === 'signup') {
    limited.registrations++
    return signIn(id, verifier!)
  }
  forget(id)
  if (action === 'bind') return redirect(res, '/#/profile')
  return redirect(res, '/?changed', '')
}
