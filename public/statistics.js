// Anonymous visit statistics for the owner panel (qdip.ai/panel). No cookies, no visitor ids.
// The same file is used on every QDIP site; marks are collected by gez.qdip.ai (repository qdip-ai/gez).
;(() => {
  const SITES = {
    'qdip.ai': 'qdip',
    'www.qdip.ai': 'qdip',
    'studio.qdip.ai': 'studio',
    'observatory.qdip.ai': 'observatory',
    'future.qdip.ai': 'future',
    'ops.qdip.ai': 'ops',
    'agro.qdip.ai': 'agro',
    'ro.qdip.ai': 'ro',
    'cats.qdip.ai': 'cats',
  }
  const site = SITES[location.hostname]
  // The owner panel sets the "me" cookie, so the owner is not counted on any site.
  if (!site || navigator.webdriver || /(?:^|; )me=1/.test(document.cookie)) return

  const zone = (Intl.DateTimeFormat().resolvedOptions().timeZone || 'unknown').replace(/[^\w+-]+/g, '-').slice(0, 40)
  // Only the first part of the path: identifiers and tokens in deeper parts never leave the page.
  const page = () => {
    const parts = location.pathname.split('/').filter(Boolean)
    if (/^(en|uk|pl)$/.test(parts[0])) parts.shift()
    if (!parts[0]) return 'home'
    return /^[a-z][a-z-]{0,23}$/.test(parts[0]) ? parts[0] : 'other'
  }
  // The address knows best: qdip.ai keeps lang="en" on <html> in every language.
  const language = () =>
    [location.pathname.split('/')[1], document.documentElement.lang.slice(0, 2)].find((l) => /^(en|uk|pl)$/.test(l)) ??
    'en'
  const allowed = () => {
    if (site === 'qdip') return page() !== 'panel'
    if (site !== 'ops') return true
    // Order tracking and request pages belong to the customers of ServiceOps companies.
    if (/^(track|request)$/.test(page())) return false
    // ServiceOps: signed-in people only with their permission, others unless they refused statistics.
    try {
      const choice = localStorage.getItem('serviceops.analytics-consent.v2')
      const signedIn = [sessionStorage, localStorage].some((store) =>
        Object.keys(store).some((key) => key.startsWith('oidc.user:'))
      )
      return signedIn
        ? choice === 'accepted'
        : (choice ?? localStorage.getItem('serviceops.analytics-consent.v1')) !== 'rejected'
    } catch {
      return false
    }
  }
  const sent = new Set()
  const mark = (event) => {
    if (sent.has(event) || !allowed()) return
    sent.add(event)
    const path = [site, language(), zone, event].join('/')
    fetch('https://gez.qdip.ai/_s/' + path, {
      method: 'POST',
      mode: 'no-cors',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      keepalive: true,
    }).catch(() => {})
  }

  const inside =
    document.referrer.startsWith(location.origin + '/') ||
    performance.getEntriesByType('navigation')[0]?.type === 'reload'
  const look = () => {
    if (document.visibilityState !== 'visible') return
    mark(inside ? 'again' : 'visit')
    mark('page-' + page())
    if (/^(decision|order)$/.test(page())) mark('form')
  }
  // The first look comes after a second, when the page has settled on its language.
  setInterval(look, 1000)
  addEventListener(
    'scroll',
    () => {
      if (scrollY > 0 && scrollY + innerHeight >= document.documentElement.scrollHeight * 0.9) mark('end')
    },
    { passive: true }
  )
  document.addEventListener(
    'click',
    (click) => {
      const link = click.target instanceof Element && click.target.closest('a[href]')
      if (!link) return
      const url = new URL(link.href, location.href)
      if (url.protocol === 'mailto:') mark('go-email')
      else if (url.protocol === 'tel:') mark('go-phone')
      else if (/(^|\.)linkedin\.com$/.test(url.hostname)) mark('go-linkedin')
      else if (url.hostname === 'gez.qdip.ai') mark('go-gez')
      else if (SITES[url.hostname] && SITES[url.hostname] !== site)
        mark('go-' + (/\/decision\/?$/.test(url.pathname) ? 'form' : SITES[url.hostname]))
    },
    true
  )
})()
