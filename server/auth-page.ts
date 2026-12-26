// Отдельная страница входа. Для неё не нужны файлы клиента и доступ к API журнала.
export function authPage(kind: 'login' | 'password', message: string, nonce: string, signedOut: boolean) {
  const change = kind === 'password'
  const field = (id: string, label: string, mode: string) => `<label for="${id}">${label}</label>
 <div class="field"><input type="password" id="${id}" name="${id}" autocomplete="${mode}" maxlength="256" autocapitalize="off" spellcheck="false" required ${id === (change ? 'current' : 'password') ? 'autofocus' : ''}>
 <button type="button" class="eye" aria-label="Показать пароль" aria-pressed="false" aria-controls="${id}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/><path class="slash" d="M3 3l18 18"/></svg></button></div>`
  const safe = message.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
  return `<!doctype html>
<html lang="ru"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#f4f6fb">
<title>${change ? 'Сменить пароль' : 'Вход'} · MedLog</title>
<link rel="icon" href="data:,">
<style nonce="${nonce}">
*{box-sizing:border-box}body{display:grid;place-items:center;min-height:100vh;min-height:100dvh;padding:24px 16px;margin:0;font:15px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif;color:#14263f;background:radial-gradient(ellipse at 50% 20%,#e6f0ff,transparent 58%),#f5f7fb}
main{width:min(100%,406px);padding:clamp(22px,6vw,36px);background:white;border:1px solid #e0e7f2;border-radius:24px;box-shadow:0 12px 45px #182f650f}
header{display:flex;align-items:center;gap:11px;font-size:21px;font-weight:720;letter-spacing:-.7px}h1{font-size:26px;letter-spacing:-.85px;line-height:1.2;margin:30px 0 8px}p{color:#596c84;margin:0 0 22px;font-size:14px}label{display:block;font-weight:600;margin:15px 0 7px;font-size:14px}
input,button{font:inherit}input{color:inherit;min-width:0;width:100%;height:49px;padding:12px 48px 12px 14px;border:1px solid #ccd6e6;border-radius:12px;font-size:16px;background:#fcfdff}input:focus{border-color:#3065e8;outline:3px solid #e4edff}
.field{position:relative}button{cursor:pointer;background:#3065e8;color:white;border:0;border-radius:12px}
.eye{position:absolute;right:5px;top:5px;display:grid;place-items:center;width:39px;height:39px;color:#62738c;background:transparent}.eye:hover{background:#edf3ff}.slash{display:none}.eye[aria-pressed=true] .slash{display:block}
.submit{margin-top:22px;font-weight:620;width:100%;min-height:48px}.submit:hover{background:#1e50d2}
.info{padding:10px 12px;color:#9e3b2d;background:#fff2ec;border-radius:11px;font-size:14px;margin:16px 0 5px}
.done{color:#08745a;background:#e5f7ee}footer{text-align:center;color:#637790;font-size:13px;margin-top:18px}a{color:#2655bf}
</style></head>
<body><main>
<header><svg viewBox="0 0 40 40" width="38" height="38" fill="none"><rect width="40" height="40" rx="12" fill="#3065e8"/><path d="M6 22h7l4-11 7 18 3-7h7" stroke="white" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/></svg>MedLog</header>
<h1>${change ? 'Сменить пароль' : 'Вход в журнал'}</h1>
<p>${change ? 'От 15 до 128 символов. После смены пароля потребуется снова войти на всех устройствах.' : 'Введите пароль, чтобы открыть личные записи.'}</p>
<form action="${change ? '/auth/password' : '/auth/login'}" method="post">
${change ? field('current', 'Текущий пароль', 'current-password') : ''}
${field('password', change ? 'Новый пароль' : 'Пароль', change ? 'new-password' : 'current-password')}
${change ? field('confirm', 'Повторите пароль', 'new-password') : ''}
${safe ? `<div role="alert" class="info ${signedOut ? 'done' : ''}">${safe}</div>` : ''}
<button class="submit" type="submit">${change ? 'Сохранить пароль' : 'Войти'}</button>
</form>
<footer>${change ? '<a href="/#/data">Вернуться в журнал</a>' : 'Сеанс завершится через час бездействия'}</footer>
</main><script nonce="${nonce}">
for(const button of document.querySelectorAll('.eye'))button.addEventListener('click',()=>{
 const field=document.getElementById(button.getAttribute('aria-controls'))
 const show=field.type==='password'
 field.type=show?'text':'password'
 button.setAttribute('aria-label',show?'Скрыть пароль':'Показать пароль')
 button.setAttribute('aria-pressed',String(show))
 field.focus()
})
${signedOut ? "try{localStorage.setItem('medlog-logout',String(Date.now()))}catch{}" : ''}
</script></body></html>`
}
