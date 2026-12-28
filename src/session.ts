import { namespace } from './instance'
export const remote =
  typeof document !== 'undefined' && !!document.querySelector('meta[name="medlog-remote"]')
const meta = (name: string) =>
  typeof document === 'undefined'
    ? ''
    : (document.querySelector<HTMLMetaElement>('meta[name="' + name + '"]')?.content ?? '')
export const sessionContext = meta('journal-context')
export const signedIn = remote || !!sessionContext
export const ownerAccess = sessionContext ? meta('journal-role') === 'owner' : true
const scope = meta('journal-scope')
export const browserKey = (name: string) => (scope ? name + '-' + scope : name)
export const refreshSession = () => {
  document.documentElement.style.visibility = 'hidden'
  location.replace('/')
}
export function installSessionTracking() {
  if (!signedIn) return
  // Only an opaque page marker is shared. The session cookie stays HttpOnly.
  const marker = namespace + '-active'
  if (sessionContext) {
    try {
      localStorage.setItem(marker, sessionContext)
    } catch {}
  }
  const hide = (event: PageTransitionEvent) => {
    if (event.persisted) document.documentElement.style.visibility = 'hidden'
  }
  const show = (event: PageTransitionEvent) => {
    if (event.persisted) refreshSession()
  }
  const changed = (event: StorageEvent) => {
    if (event.key === namespace + '-logout' || (event.key === marker && event.newValue !== sessionContext))
      refreshSession()
  }
  window.addEventListener('pagehide', hide)
  window.addEventListener('pageshow', show)
  window.addEventListener('storage', changed)
  return () => {
    window.removeEventListener('pagehide', hide)
    window.removeEventListener('pageshow', show)
    window.removeEventListener('storage', changed)
  }
}
export function logout() {
  if (!signedIn) return
  const form = document.createElement('form')
  form.method = 'post'
  form.action = '/auth/logout'
  if (sessionContext) {
    const context = document.createElement('input')
    context.type = 'hidden'
    context.name = 'context'
    context.value = sessionContext
    form.append(context)
  }
  document.body.append(form)
  form.submit()
}
