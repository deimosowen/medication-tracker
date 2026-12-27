export type FormKind = 'login' | 'register' | 'password' | 'rename' | 'recover' | 'recovery' | 'issued'
export type PageOptions = {
  kind: FormKind
  nonce: string
  message?: string
  success?: boolean
  local?: boolean
  login?: string
  context?: string
  code?: string
  signedOut?: boolean
}
const escape = (s: string) =>
  s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
const title: Record<FormKind, string> = {
  login: 'Вход в журнал',
  register: 'Создать аккаунт',
  password: 'Сменить пароль',
  rename: 'Изменить логин',
  recover: 'Задать новый пароль',
  recovery: 'Резервный код',
  issued: 'Сохраните код',
}
const text: Record<FormKind, string> = {
  login: 'Войдите, чтобы открыть личный журнал.',
  register: 'У вас будет свой журнал с отдельными записями, запасами и анализами.',
  password:
    'После смены пароля войдите заново на всех устройствах. Старый резервный код перестанет действовать.',
  rename: 'После изменения логина войдите заново на всех устройствах. Почта в профиле останется прежней.',
  recover: 'Введите логин и одноразовый резервный код. После смены пароля все активные сеансы завершатся.',
  recovery:
    'Подтвердите пароль, чтобы получить одноразовый код на случай потери доступа. Новый код заменит прежний.',
  issued:
    'Этот код показывается один раз. Сохраните его в менеджере паролей. Любой, кто знает логин и код, может установить новый пароль.',
}
const eye = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3l18 18"/></svg>`
const primary = {
  login: 'Войти',
  register: 'Зарегистрироваться',
  password: 'Сохранить пароль',
  rename: 'Изменить логин',
  recover: 'Сохранить пароль',
  recovery: 'Получить новый код',
  issued: '',
}
export function authPage({
  kind,
  nonce,
  message = '',
  success,
  local,
  login = '',
  context = '',
  code = '',
  signedOut,
}: PageOptions) {
  const password = (id: string, label: string, mode: string) => `<label for="${id}">${label}</label>
 <div class="field"><input type="password" id="${id}" name="${id}" autocomplete="${mode}" maxlength="256" autocapitalize="off" spellcheck="false" required>
 <button type="button" class="eye" aria-label="Показать пароль" aria-pressed="false" aria-controls="${id}">${eye}</button></div>`
  const loginField = `<label for="login">${kind === 'rename' ? 'Новый логин' : 'Логин или почта'}</label><input id="login" name="login" autocomplete="username" value="${escape(login)}" maxlength="254" inputmode="email" autocapitalize="off" spellcheck="false" required>
 ${kind === 'register' || kind === 'rename' ? '<small>От 3 до 48 букв или цифр. Можно использовать точку, дефис и подчёркивание. Также подойдёт адрес почты.</small>' : ''}`
  const pair = kind === 'register' || kind === 'password' || kind === 'recover'
  const loginPage = kind === 'login' || kind === 'register'
  const logged = kind === 'rename' || kind === 'password' || kind === 'recovery'
  return `<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#f5f6fa">
<title>${title[kind]} · MedLog</title><link rel="icon" href="data:,">
<style nonce="${nonce}">
*{box-sizing:border-box}
body{display:grid;place-items:center;min-height:100vh;min-height:100dvh;padding:32px 16px;margin:0;font:15px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;color:#1b2342;background:radial-gradient(ellipse at 10% 12%,#e0e6ff,transparent 58%),radial-gradient(ellipse at 95% 100%,#e1f4ef,transparent 45%),#f5f6fa}
main{width:min(100%,448px);min-width:0;padding:clamp(22px,6vw,36px);background:white;border:1px solid #e3e7f2;border-radius:26px;box-shadow:0 18px 70px #28396f13}
header{display:flex;align-items:center;gap:12px;font-size:21px;font-weight:720;letter-spacing:-.7px}header svg{filter:drop-shadow(0 3px 4px #4357d626)}
h1{font-size:27px;letter-spacing:-.85px;line-height:1.2;margin:26px 0 9px}p{color:#5d6984;margin:0 0 18px;font-size:14px}
label{display:block;font-weight:600;margin:15px 0 6px;font-size:14px}
input,button{font:inherit}input{color:inherit;min-width:0;width:100%;height:48px;padding:12px 14px;border:1px solid #d5daea;border-radius:12px;font-size:16px;background:#fcfdff}
input:focus,button:focus-visible,a:focus-visible{border-color:#5364d8;outline:3px solid #dce1ff}
small{display:block;margin-top:6px;color:#626e89;font-size:12px;line-height:1.45}
.field{position:relative}.field input{padding-right:48px}button{cursor:pointer;background:#4357d6;color:white;border:0;border-radius:12px}
.eye{position:absolute;right:4px;top:4px;display:grid;place-items:center;width:40px;height:40px;color:#62738c;background:transparent}.eye:hover{background:#edf0ff}.slash{display:none}.eye[aria-pressed=true] .slash{display:block}
.submit{display:flex;align-items:center;justify-content:center;margin-top:22px;font-weight:610;width:100%;min-height:48px;background:#4357d6;color:#fff;text-decoration:none;border-radius:12px}
.submit:hover{background:#3346c2}.info{padding:10px 12px;color:#933a2c;background:#fff2ec;border-radius:11px;font-size:14px;margin:16px 0 5px}
.done{color:#086650;background:#e5f7ee}footer{text-align:center;color:#637790;font-size:13px;margin-top:18px}a{color:#384cc3;text-underline-offset:3px}
nav{display:flex;padding:4px;margin:24px 0 0;border-radius:13px;background:#f0f2f8;gap:4px}nav a{flex:1;padding:9px 5px;border-radius:10px;text-decoration:none;text-align:center;font-size:14px;font-weight:560;color:#5d6984}
nav a[aria-current=page]{color:#384cc3;background:white;box-shadow:0 1px 5px #1f37631c}nav+h1{margin-top:22px}
aside{font-size:13px;padding:13px 15px;border-radius:13px;background:#f1f3ff;color:#45517b;overflow-wrap:anywhere;margin-top:14px}
.code{height:auto;white-space:pre-wrap;overflow-wrap:anywhere;user-select:all;display:block;padding:15px;font:600 16px/1.6 monospace;background:#eff2ff;border-radius:12px;color:#3244ac}
.copy{display:block;margin:10px auto 0;font-weight:560;background:transparent;color:#384cc3;padding:10px}
@media(max-width:480px){body{padding:18px 10px}main{padding:22px 18px;border-radius:20px}h1{font-size:24px}nav{margin-top:20px}nav a{font-size:13px}}
</style></head>
<body><main>
<header><svg viewBox="0 0 40 40" width="38" height="38" fill="none" aria-hidden="true"><rect width="40" height="40" rx="12" fill="#4357d6"/><path d="M6 22h7l4-11 7 18 3-7h7" stroke="white" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>MedLog</header>
${loginPage ? `<nav aria-label="Доступ к журналу"><a href="/auth/login" ${kind === 'login' ? 'aria-current="page"' : ''}>Вход</a><a href="/auth/register" ${kind === 'register' ? 'aria-current="page"' : ''}>Регистрация</a></nav>` : ''}
<h1>${title[kind]}</h1>
<p>${text[kind]}</p>
${message ? `<div role="alert" class="info ${success ? 'done' : ''}">${escape(message)}</div>` : ''}
${
  kind === 'issued'
    ? `<code class="code" id="code">${escape(code)}</code>
<button type="button" id="copy" class="copy">Скопировать код</button>
<a class="submit" href="/#/profile">Вернуться в профиль</a>`
    : `<form action="/auth/${kind}" method="post">
${logged ? `<input type="hidden" name="context" value="${escape(context)}">` : ''}
${loginPage || kind === 'recover' || kind === 'rename' ? loginField : ''}
${logged ? password('current', 'Текущий пароль', 'current-password') : ''}
${kind === 'recover' ? password('code', 'Резервный код', 'off') : ''}
${kind === 'login' ? password('password', 'Пароль', 'current-password') : ''}
${pair ? password('password', kind === 'register' ? 'Пароль' : 'Новый пароль', 'new-password') + '<small>От 15 до 128 символов. Можно использовать фразу из нескольких слов.</small>' + password('confirm', 'Повторите пароль', 'new-password') : ''}
${kind === 'register' ? '<aside>Выбранное имя или адрес служит логином. Подтверждение по почте не требуется. После регистрации сохраните резервный код в профиле.</aside>' : ''}
<button type="submit" class="submit">${primary[kind]}</button>
</form>
<footer>${logged ? '<a href="/#/profile">Вернуться в профиль</a>' : kind === 'login' ? '<a href="/auth/recover">Забыли пароль?</a>' : '<a href="/auth/login">Вернуться ко входу</a>'}</footer>
${local && kind === 'login' ? '<aside>Первый вход владельца на этом компьютере — <a href="/auth/recover">задать пароль по резервному коду</a>.</aside>' : ''}`
}
</main><script nonce="${nonce}">
for(const button of document.querySelectorAll('.eye'))button.addEventListener('click',()=>{
 const field=document.getElementById(button.getAttribute('aria-controls'))
 const show=field.type==='password'
 field.type=show?'text':'password'
 button.setAttribute('aria-label',show?'Скрыть пароль':'Показать пароль')
 button.setAttribute('aria-pressed',String(show))
 field.focus()
})
const copy=document.getElementById('copy')
if(copy)copy.addEventListener('click',async()=>{
 try{await navigator.clipboard.writeText(document.getElementById('code').textContent);copy.textContent='Код скопирован'}catch{copy.textContent='Выделите и скопируйте код выше'}
})
window.addEventListener('pageshow',e=>{if(e.persisted)location.replace('/')})
${signedOut ? "try{localStorage.setItem('medlog-logout',String(Date.now()))}catch{}" : ''}
</script></body></html>`
}
