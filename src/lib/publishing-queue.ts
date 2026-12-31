import 'server-only'

import { createHash, createSign } from 'node:crypto'
import { z } from 'zod'

/**
 * The Instagram queue. The Google Sheet is the only source of truth: posts are read from it and the owner's decisions
 * are written back into the same row, with the status words the sheet already uses (DRAFT, READY).
 */
export type Post = {
  id: string
  kind: string
  text: string
  alt: string
  media: string[]
  at: string | null
  mark: string
  state: 'wait' | 'ok' | 'fix' | 'done' | 'busy'
  note: string
  /** Approved before, but the text or the files are different now. */
  changed: boolean
  /** The publisher takes a carousel only after its files are marked as checked. */
  unchecked: boolean
}

const TAB = 'Queue'
const COLUMNS = {
  status: 'Status',
  text: 'Caption',
  media: 'Media URL',
  notes: 'Notes',
  at: 'Scheduled at (Warsaw)',
  kind: 'Format',
  container: 'Container ID',
  published: 'Media ID',
  alt: 'Alt text',
  weekday: 'Weekday',
  slot: 'Time slot',
  id: 'Post ID',
  slide2: 'Carousel slide 2 URL',
  slide3: 'Carousel slide 3 URL',
  slide4: 'Carousel slide 4 URL',
  slide5: 'Carousel slide 5 URL',
  assets: 'Carousel asset status',
} as const
type Column = keyof typeof COLUMNS
type Row = { number: number; cells: Record<Column, string> }

export const decisionSchema = z
  .object({
    id: z.string().min(1).max(80),
    mark: z.string().regex(/^[0-9a-f]{12}$/),
    action: z.enum(['approve', 'revise', 'reset', 'move']),
    at: z
      .string()
      .regex(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d$/)
      .refine((at) => new Date(`${at.slice(0, 10)}T00:00:00Z`).toISOString().startsWith(at.slice(0, 10)))
      .optional(),
    note: z.string().trim().min(1).max(2000).optional(),
  })
  .strict()
export type Decision = z.infer<typeof decisionSchema>
export type DecisionResult = { status: 200; post: Post } | { status: 404 | 409 | 422 | 502 | 503; reason: string }

const accountSchema = z.object({ client_email: z.string().email(), private_key: z.string().includes('PRIVATE KEY') })

function settings() {
  try {
    const account = accountSchema.parse(JSON.parse(process.env.PUBLISHING_GOOGLE_ACCOUNT ?? ''))
    const sheet = z
      .string()
      .regex(/^[\w-]{20,}$/)
      .parse(process.env.PUBLISHING_SHEET_ID)
    return { account, sheet }
  } catch {
    return null
  }
}

let token: { value: string; until: number; email: string } | null = null

async function accessToken(account: z.infer<typeof accountSchema>) {
  const now = Math.floor(Date.now() / 1000)
  if (token && token.email === account.client_email && token.until > now + 60) return token.value
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({
    iss: account.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  })}`
  const assertion = `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url')}`
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    cache: 'no-store',
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) throw new Error(`Google sign-in answered ${response.status}`)
  const body = z.object({ access_token: z.string(), expires_in: z.number() }).parse(await response.json())
  token = { value: body.access_token, until: now + body.expires_in, email: account.client_email }
  return token.value
}

async function sheets(path: string, init: RequestInit = {}) {
  const config = settings()
  if (!config) throw new NotConnected()
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${config.sheet}/values${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await accessToken(config.account)}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Google Sheets answered ${response.status}`)
  return response.json() as Promise<unknown>
}

class NotConnected extends Error {}

const letter = (index: number): string =>
  (index >= 26 ? letter(Math.floor(index / 26) - 1) : '') + String.fromCharCode(65 + (index % 26))

/** Columns are found by their names, so moving a column in the sheet cannot send a decision to a wrong cell. */
async function readRows() {
  const body = z
    .object({ values: z.array(z.array(z.coerce.string())).default([]) })
    .parse(await sheets(`/${TAB}!A1:AZ1000?valueRenderOption=FORMATTED_VALUE`))
  const [header = [], ...lines] = body.values
  const position = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, name]) => {
      if (header.filter((cell) => cell.trim() === name).length !== 1) throw new Error(`Column "${name}" is not clear`)
      return [key, header.findIndex((cell) => cell.trim() === name)]
    })
  ) as Record<Column, number>
  const rows: Row[] = lines.map((line, i) => ({
    number: i + 2,
    cells: Object.fromEntries(
      Object.entries(position).map(([key, index]) => [key, (line[index] ?? '').trim()])
    ) as Record<Column, string>,
  }))
  return { rows: rows.filter(({ cells }) => cells.status), position }
}

/** Drive files are known by their id; other https links are kept as they are. */
function mediaOf(cells: Row['cells']) {
  const sixth = /6-й слайд:\s*(https:\/\/\S+?)[.,]?(?:\s|$)/.exec(cells.notes)?.[1]
  const links =
    cells.kind === 'CAROUSEL'
      ? [cells.media, cells.slide2, cells.slide3, cells.slide4, cells.slide5, sixth ?? '']
      : [cells.media]
  return links.flatMap((link) => {
    const id = /^https:\/\/drive\.(?:usercontent\.)?google\.com\/(?:.*[?&]id=|file\/d\/)([\w-]{20,})/.exec(link)?.[1]
    return id ? [id] : /^https:\/\/\S+$/.test(link) ? [link] : []
  })
}

const markOf = (cells: Row['cells'], media: string[]) =>
  createHash('sha256')
    .update(JSON.stringify([cells.kind, cells.text, media]))
    .digest('hex')
    .slice(0, 12)

/** The topmost such line in the notes is the owner's last decision; it names the version it was made for. */
const DECISION = /^(ПОГОДЖЕНО|ДООПРАЦЮВАТИ|ЗНЯТО) • [^•\n]* • власник у панелі • версія ([0-9a-f]{12})(?: • (.*))?/m

function toPost({ number, cells }: Row): Post {
  const media = mediaOf(cells)
  const mark = markOf(cells, media)
  const [, word, version, note = ''] = DECISION.exec(cells.notes) ?? []
  const done = cells.status === 'PUBLISHED'
  const busy = !done && (!['DRAFT', 'READY'].includes(cells.status) || Boolean(cells.container || cells.published))
  const changed = cells.status === 'READY' && word === 'ПОГОДЖЕНО' && version !== mark
  const state = done
    ? 'done'
    : busy
      ? 'busy'
      : cells.status === 'READY'
        ? changed
          ? 'wait'
          : 'ok'
        : word === 'ДООПРАЦЮВАТИ' && version === mark
          ? 'fix'
          : 'wait'
  return {
    id: cells.id || `row-${number}`,
    kind: cells.kind,
    text: cells.text,
    alt: cells.alt,
    media,
    at: /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(cells.at) ? cells.at : null,
    mark,
    state,
    note: state === 'fix' ? note : '',
    changed,
    unchecked: !done && cells.kind === 'CAROUSEL' && cells.assets !== 'VERIFIED',
  }
}

const inWarsaw = (time: number) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Warsaw', dateStyle: 'short', timeStyle: 'short' }).format(time)

export type QueueResult = { status: 'ready'; posts: Post[] } | { status: 'off' | 'failed' }

export async function readQueue(): Promise<QueueResult> {
  try {
    return { status: 'ready', posts: (await readRows()).rows.map(toPost) }
  } catch (error) {
    if (error instanceof NotConnected) return { status: 'off' }
    console.error('publishing queue: read failed:', error instanceof Error ? error.message : 'unknown')
    return { status: 'failed' }
  }
}

let queue: Promise<unknown> = Promise.resolve()

/** Decisions run one after another. The row is read again right before writing: what the owner saw must still be there. */
export function decide(decision: Decision, now = Date.now()): Promise<DecisionResult> {
  const result = queue.then(() => write(decision, now))
  queue = result.catch(() => undefined)
  return result
}

async function write(decision: Decision, now: number): Promise<DecisionResult> {
  try {
    const { rows, position } = await readRows()
    const found = rows.filter(({ cells }) => cells.id === decision.id)
    if (found.length !== 1) return { status: 404, reason: 'Допис у таблиці не знайдено.' }
    const row = found[0]
    const post = toPost(row)
    if (post.state === 'done' || post.state === 'busy')
      return { status: 409, reason: 'Допис уже публікується або вийшов.' }
    if (post.mark !== decision.mark) return { status: 409, reason: 'Допис змінився. Перегляньте нову версію.' }

    const at = decision.at ?? post.at
    if (decision.action === 'move' && !decision.at) return { status: 422, reason: 'Оберіть дату й час.' }
    if (decision.action === 'revise' && !decision.note) return { status: 422, reason: 'Напишіть, що виправити.' }
    if (decision.action === 'approve' || decision.at) {
      // The publisher prepares a picture or a video one hour ahead and a carousel three hours ahead.
      const hours = row.cells.kind === 'CAROUSEL' ? 4 : 2
      if (!at || at < inWarsaw(now + hours * 3_600_000))
        return { status: 422, reason: `Оберіть час щонайменше за ${hours} години від зараз.` }
    }

    const cells: Partial<Record<Column, string>> = {}
    if (decision.at) {
      cells.at = decision.at
      cells.weekday = ['Нд', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'][
        new Date(`${decision.at.slice(0, 10)}T00:00:00Z`).getUTCDay()
      ]
      cells.slot = decision.at.slice(11)
    }
    if (decision.action !== 'move') {
      const word = { approve: 'ПОГОДЖЕНО', revise: 'ДООПРАЦЮВАТИ', reset: 'ЗНЯТО' }[decision.action]
      const note = decision.action === 'revise' ? ` • ${decision.note!.replace(/\s+/g, ' ')}` : ''
      cells.status = decision.action === 'approve' ? 'READY' : 'DRAFT'
      const line = `${word} • ${inWarsaw(now)} • власник у панелі • версія ${post.mark}${note}`
      // A cell holds 50 000 characters; the older history is kept as long as it fits.
      cells.notes = `${line}\n${row.cells.notes}`.trim().slice(0, 45_000)
    }
    await sheets(':batchUpdate', {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: Object.entries(cells).map(([key, value]) => ({
          range: `${TAB}!${letter(position[key as Column])}${row.number}`,
          values: [[value]],
        })),
      }),
    })
    return { status: 200, post: toPost({ ...row, cells: { ...row.cells, ...cells } }) }
  } catch (error) {
    if (error instanceof NotConnected) return { status: 503, reason: 'Таблицю ще не підключено.' }
    console.error('publishing queue: write failed:', error instanceof Error ? error.message : 'unknown')
    return { status: 502, reason: 'Не збережено: Google Sheets не відповідає.' }
  }
}
