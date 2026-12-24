export const QDIP_META_PIXEL_HOST_PATTERN = '^(?:www\\.)?qdip\\.ai$'
const PIXEL_ID = '1697076251827715'
const SUBMISSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

type Pixel = {
  (...args: unknown[]): void
  callMethod?: (...args: unknown[]) => void
  queue: unknown[][]
  push?: Pixel
  loaded: boolean
  version: string
}

export interface PixelBrowser {
  location: { hostname: string }
  document: Document
  fbq?: Pixel
  _fbq?: Pixel
}

export function eligibleMetaLeadId(
  receipt: unknown,
  variant: 'decision' | 'serviceops',
  consent: boolean
): string | null {
  if (!consent || variant !== 'decision' || typeof receipt !== 'object' || receipt === null) return null
  if (
    !('ok' in receipt) ||
    receipt.ok !== true ||
    !('conversionEligible' in receipt) ||
    receipt.conversionEligible !== true ||
    !('id' in receipt) ||
    typeof receipt.id !== 'string' ||
    !SUBMISSION_ID.test(receipt.id)
  )
    return null
  return receipt.id
}

const sentReceipts = new Set<string>()
let initialized = false

function loadPixel(browser: PixelBrowser): Pixel {
  if (browser.fbq) return browser.fbq
  const pixel: Pixel = Object.assign(
    (...args: unknown[]) => {
      if (pixel.callMethod) pixel.callMethod(...args)
      else pixel.queue.push(args)
    },
    { queue: [] as unknown[][], loaded: true, version: '2.0' }
  )
  pixel.push = pixel
  browser.fbq = pixel
  browser._fbq ??= pixel

  const script = browser.document.createElement('script')
  script.async = true
  script.src = 'https://connect.facebook.net/en_US/fbevents.js'
  script.dataset.qdipMetaPixel = 'true'
  browser.document.head.appendChild(script)
  return pixel
}

/** Called only after a consented, confirmed new inquiry has left the DOM. */
export function trackMetaLead(receiptId: string, browser: PixelBrowser = window): void {
  if (!new RegExp(QDIP_META_PIXEL_HOST_PATTERN).test(browser.location.hostname) || sentReceipts.has(receiptId)) return
  try {
    const pixel = loadPixel(browser)
    if (!initialized) {
      pixel('set', 'autoConfig', false, PIXEL_ID)
      pixel('init', PIXEL_ID)
      initialized = true
    }
    pixel('trackSingle', PIXEL_ID, 'Lead', {}, { eventID: receiptId })
    sentReceipts.add(receiptId)
  } catch {
    // Measurement is optional: never interrupt or invalidate the delivered inquiry.
  }
}
