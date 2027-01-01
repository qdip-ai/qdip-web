import 'server-only'

import { createHash, createSign, randomInt } from 'node:crypto'
import { z } from 'zod'
import type { PanelPerson } from '@/lib/owner-access'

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
  /** Changes with any cell of the row; a decision is taken only for the row the owner saw. */
  revision: string
  state: 'wait' | 'ok' | 'fix' | 'done' | 'busy'
  note: string
  /** Who wrote the note. */
  by: string
  /** Approved before, but the text or the files are different now. */
  changed: boolean
  /** READY in the sheet, so the publisher may take it, whatever the state above says. */
  approved: boolean
  /** A draft stopped by an explicit line in the notes. */
  hold: boolean
  /** Why the publisher could not publish this post even if it were approved. */
  blocked: string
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
  children: 'Carousel child IDs',
} as const
type Column = keyof typeof COLUMNS
type Row = { number: number; cells: Record<Column, string> }

const POST_ID = /^[\w-]{1,80}$/

export const decisionSchema = z
  .object({
    id: z.string().regex(POST_ID),
    revision: z.string().regex(/^[0-9a-f]{16}$/),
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
export type DecisionResult = { status: 200; post: Post } | { status: 403 | 404 | 409 | 422 | 502 | 503; reason: string }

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

export async function sheets(path: string, init: RequestInit = {}) {
  const config = settings()
  if (!config) throw new NotConnected()
  const response = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${config.sheet}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${await accessToken(config.account)}`, 'Content-Type': 'application/json' },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Google Sheets answered ${response.status}`)
  return response.json() as Promise<unknown>
}

export class NotConnected extends Error {}

export function unavailable(error: unknown): [number, { reason: string }] {
  if (error instanceof NotConnected) return [503, { reason: 'Таблицю ще не підключено.' }]
  console.error('publishing access: failed:', error instanceof Error ? error.message : 'unknown')
  return [502, { reason: 'Google Таблиця не відповідає.' }]
}

const cellsOf = (line: string[], position: Record<Column, number>) =>
  Object.fromEntries(Object.entries(position).map(([key, index]) => [key, (line[index] ?? '').trim()])) as Record<
    Column,
    string
  >

/** Columns are found by their names, so moving a column in the sheet cannot send a decision to a wrong cell. */
async function readRows() {
  const body = z
    .object({ values: z.array(z.array(z.coerce.string())).default([]) })
    .parse(await sheets(`/values/${TAB}!A1:AZ1000?valueRenderOption=FORMATTED_VALUE`))
  const [header = [], ...lines] = body.values
  const position = Object.fromEntries(
    Object.entries(COLUMNS).map(([key, name]) => {
      if (header.filter((cell) => cell.trim() === name).length !== 1) throw new Error(`Column "${name}" is not clear`)
      return [key, header.findIndex((cell) => cell.trim() === name)]
    })
  ) as Record<Column, number>
  const rows: Row[] = lines.map((line, i) => ({
    number: i + 2,
    cells: cellsOf(line, position),
  }))
  return { rows: rows.filter(({ cells }) => cells.status), position }
}

const STORAGE = 'https://qdip-reel-storage-sandbox.up.railway.app'

/** Drive files are known by their id. Besides Drive only our own storage is accepted; any other link is not shown. */
function mediaFrom(link: string): string[] {
  if (!URL.canParse(link)) return []
  const url = new URL(link)
  if (url.protocol !== 'https:' || url.username || url.password || url.port) return []
  if (url.hostname === 'drive.google.com' || url.hostname === 'drive.usercontent.google.com') {
    const id = url.searchParams.get('id') ?? /^\/file\/d\/([^/]+)/.exec(url.pathname)?.[1] ?? ''
    return /^[\w-]{20,100}$/.test(id) ? [id] : []
  }
  return url.href === link && url.origin === STORAGE && /^\/[\w./%-]+$/.test(url.pathname) && !url.search && !url.hash
    ? [link]
    : []
}

/** The topmost such line in the notes is the last decision; it names who made it and the version it was made for. */
const DECISION =
  /^(ПОГОДЖЕНО|ДООПРАЦЮВАТИ|ЗНЯТО) • [^•\n]* • (власник|SMM(?: [^•\n]*)?) у панелі • версія ([0-9a-f]{12})(?: • (.*))?/

/** Words written in the panel are never read as instructions about files. */
const editorial = (notes: string) =>
  notes
    .split('\n')
    .filter((line) => !DECISION.test(line))
    .join('\n')

/** The line the sheet uses for a stopped post, «IG-10 • HOLD / НЕ ПУБЛІКУВАТИ • …». The word inside a sentence does not count. */
const HOLD = /^(?:[\w-]+ • )?HOLD \/ НЕ ПУБЛІКУВАТИ(?= •|\s*$)/m

const slotsOf = (cells: Row['cells']) => [cells.media, cells.slide2, cells.slide3, cells.slide4, cells.slide5]
const sixthOf = (cells: Row['cells']) =>
  /6-й слайд:\s*(https:\/\/\S+?)[.,]?(?:\s|$)/.exec(editorial(cells.notes))?.[1] ?? ''

const mediaOf = (cells: Row['cells']) =>
  (cells.kind === 'CAROUSEL' ? [...slotsOf(cells), sixthOf(cells)] : [cells.media]).flatMap(mediaFrom)

export const digest = (value: unknown, length: number) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, length)

/** The same conditions the publishing scenario has: a post it would silently skip cannot be approved. */
function blockedBy(cells: Row['cells'], media: string[]) {
  if (!['IMAGE', 'REELS', 'CAROUSEL'].includes(cells.kind)) return 'Невідомий формат допису.'
  if (!cells.text) return 'Немає тексту.'
  if (!media.length) return 'Немає файлу, який можна показати.'
  if (/^https:\/\/drive\.google\.com\/file\//.test(cells.media))
    return 'Посилання веде на сторінку Диска, а не на файл.'
  if (cells.kind !== 'CAROUSEL') return ''
  if (sixthOf(cells)) return 'У каруселі 6 слайдів, а публікація підтримує рівно 5.'
  if (slotsOf(cells).some((link) => mediaFrom(link).length !== 1))
    return 'У каруселі має бути рівно 5 слайдів окремими файлами.'
  if (cells.assets !== 'VERIFIED') return 'Файли каруселі ще не перевірено.'
  if (slotsOf(cells).some((link) => !link.startsWith(`${STORAGE}/`)))
    return 'Файли каруселі ще не у сховищі для публікації.'
  return ''
}

/** Includes the links exactly as the publisher will read them, not only the files recognised in them. */
const versionOf = (cells: Row['cells'], media: string[]) =>
  digest([cells.kind, cells.text, cells.alt, media, slotsOf(cells)], 12)

function toPost({ number, cells }: Row): Post {
  const media = mediaOf(cells)
  const current = versionOf(cells, media)
  const last = cells.notes.split('\n').find((line) => DECISION.test(line)) ?? ''
  const [, word, by = '', version, note = ''] = DECISION.exec(last) ?? []
  const done = cells.status === 'PUBLISHED'
  const taken = Boolean(cells.container || cells.published || cells.children)
  const busy = !done && (!['DRAFT', 'READY'].includes(cells.status) || taken)
  const changed = cells.status === 'READY' && word === 'ПОГОДЖЕНО' && version !== current
  const blocked = done || busy ? '' : blockedBy(cells, media)
  const ready = cells.status === 'READY' && !changed && !blocked
  const revise = cells.status === 'DRAFT' && word === 'ДООПРАЦЮВАТИ' && version === current
  return {
    id: POST_ID.test(cells.id) ? cells.id : `row-${number}`,
    kind: cells.kind,
    text: cells.text,
    alt: cells.alt,
    media,
    at: /^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(cells.at) ? cells.at : null,
    revision: digest(cells, 16),
    state: done ? 'done' : busy ? 'busy' : ready ? 'ok' : revise ? 'fix' : 'wait',
    note: revise ? note : '',
    by: revise ? by : '',
    changed: changed && !busy,
    approved: cells.status === 'READY' && !busy,
    hold: cells.status === 'DRAFT' && !busy && HOLD.test(editorial(cells.notes)),
    blocked,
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
export function decide(decision: Decision, person: PanelPerson, now = Date.now()): Promise<DecisionResult> {
  const result = queue.then(() => write(decision, person, now))
  queue = result.catch(() => undefined)
  return result
}

const post = (path: string, body: object) => sheets(path, { method: 'POST', body: JSON.stringify(body) })
const valuesSchema = z.object({ values: z.array(z.array(z.coerce.string())).default([]) })

/**
 * Writes into the row itself, not into a row number. A temporary mark is attached to the row, the row is read by that
 * mark, it and the column names must still be what the owner saw, and only then the cells are written by the same mark. If rows are moved,
 * added or removed meanwhile, the mark goes with the row. Google Sheets has no conditional write, so a change of the
 * same row between the last read and the write can only be noticed afterwards.
 */
async function writeToRow(row: Row, position: Record<Column, number>, cells: Partial<Record<Column, string>>) {
  const book = z
    .object({ sheets: z.array(z.object({ properties: z.object({ sheetId: z.number(), title: z.string() }) })) })
    .parse(await sheets('?fields=sheets.properties(sheetId,title)'))
  const sheetId = book.sheets.find(({ properties }) => properties.title === TAB)?.properties.sheetId
  if (sheetId === undefined) throw new Error('No Queue tab')
  const metadataId = randomInt(1, 2 ** 31 - 1)
  const dataFilter = { developerMetadataLookup: { metadataId } }
  await post(':batchUpdate', {
    requests: [
      {
        createDeveloperMetadata: {
          developerMetadata: {
            metadataId,
            metadataKey: 'owner-panel-write',
            visibility: 'PROJECT',
            location: {
              dimensionRange: { sheetId, dimension: 'ROWS', startIndex: row.number - 1, endIndex: row.number },
            },
          },
        },
      },
    ],
  })
  try {
    const read = async (filter: object) =>
      z
        .object({ valueRanges: z.array(z.object({ valueRange: valuesSchema })).length(1) })
        .parse(await post('/values:batchGetByDataFilter', { dataFilters: [filter], majorDimension: 'ROWS' }))
        .valueRanges[0].valueRange.values[0] ?? []
    const [header, current] = await Promise.all([read({ a1Range: `${TAB}!1:1` }), read(dataFilter)])
    const columnsMoved = Object.entries(position).some(([key, at]) => header[at]?.trim() !== COLUMNS[key as Column])
    if (columnsMoved || digest(cellsOf(current, position), 16) !== digest(row.cells, 16)) return 'changed'
    // null leaves a cell as it is.
    const line: (string | null)[] = Array(Math.max(...Object.values(position)) + 1).fill(null)
    for (const [key, value] of Object.entries(cells)) line[position[key as Column]] = value
    const written = z.object({ responses: z.array(z.object({ updatedData: valuesSchema })).length(1) }).parse(
      await post('/values:batchUpdateByDataFilter', {
        valueInputOption: 'RAW',
        includeValuesInResponse: true,
        responseValueRenderOption: 'FORMATTED_VALUE',
        data: [{ dataFilter, majorDimension: 'ROWS', values: [line] }],
      })
    )
    return cellsOf(written.responses[0].updatedData.values[0] ?? [], position)
  } finally {
    await post(':batchUpdate', { requests: [{ deleteDeveloperMetadata: { dataFilter } }] }).catch(() => {
      console.error('publishing queue: a temporary row mark was not removed')
    })
  }
}

/** A person who prepares posts cannot approve, and cannot change what the owner has already decided. */
function notAllowed(action: Decision['action'], row: Row, seen: Post) {
  if (action === 'approve') return 'Погоджує лише власник.'
  if (row.cells.status === 'READY') return 'Допис уже погоджено. Змінити його може лише власник.'
  if (action !== 'move' && seen.state === 'fix' && seen.by === 'власник') return 'Правку власника змінює лише власник.'
  return ''
}

async function write(decision: Decision, person: PanelPerson, now: number): Promise<DecisionResult> {
  try {
    const { rows, position } = await readRows()
    const found = rows.filter(({ cells }) => cells.id === decision.id)
    if (found.length !== 1) return { status: 404, reason: 'Допис у таблиці не знайдено.' }
    const row = found[0]
    const seen = toPost(row)
    if (seen.state === 'done' || seen.state === 'busy')
      return { status: 409, reason: 'Допис уже публікується або вийшов.' }
    if (seen.revision !== decision.revision)
      return { status: 409, reason: 'Допис у таблиці змінився. Перегляньте його ще раз.' }

    const no = person.owner ? '' : notAllowed(decision.action, row, seen)
    if (no) return { status: 403, reason: no }

    const at = decision.at ?? seen.at
    if (decision.action === 'move' && !decision.at) return { status: 422, reason: 'Оберіть дату й час.' }
    if (decision.action === 'revise' && !decision.note) return { status: 422, reason: 'Напишіть, що виправити.' }
    // The publisher takes a READY picture or video up to two hours before its time, and a carousel up to four.
    const hours = row.cells.kind === 'CAROUSEL' ? 4 : 2
    const soon = inWarsaw(now + hours * 3_600_000)
    // In that time only stopping is allowed: refusing it would be worse than a rare clash with the publisher.
    const taking = row.cells.status === 'READY' && seen.at && seen.at >= inWarsaw(now).slice(0, 13) && seen.at < soon
    if (taking && (decision.action === 'approve' || decision.action === 'move'))
      return { status: 409, reason: 'Допис уже готується до публікації. Зараз його можна лише зняти.' }
    if (decision.action === 'approve' && seen.blocked) return { status: 422, reason: seen.blocked }
    if (decision.action === 'approve' || decision.at) {
      if (!at || at < soon) return { status: 422, reason: `Оберіть час щонайменше за ${hours} години від зараз.` }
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
      const by = person.owner ? 'власник' : `SMM ${person.name.replace(/[•\s]+/g, ' ').slice(0, 60)}`.trim()
      const line = `${word} • ${inWarsaw(now)} • ${by} у панелі • версія ${versionOf(row.cells, seen.media)}${note}`
      cells.notes = `${line}\n${row.cells.notes}`.trim()
      // A cell holds 50 000 characters. Older notes are never cut.
      if (cells.notes.length > 49_000) return { status: 422, reason: 'У Notes цього допису немає місця.' }
    }
    const after = await writeToRow(row, position, cells)
    if (after === 'changed') return { status: 409, reason: 'Допис у таблиці змінився. Перегляньте його ще раз.' }
    const same = Object.entries({ ...row.cells, ...cells }).every(([key, value]) => after[key as Column] === value)
    if (!same) {
      console.error('publishing queue: the row changed during the write:', decision.id)
      return { status: 409, reason: 'Таблицю змінювали одночасно з вами. Перевірте цей допис у таблиці.' }
    }
    return { status: 200, post: toPost({ ...row, cells: after }) }
  } catch (error) {
    if (error instanceof NotConnected) return { status: 503, reason: 'Таблицю ще не підключено.' }
    console.error('publishing queue: write failed:', error instanceof Error ? error.message : 'unknown')
    return { status: 502, reason: 'Не збережено: Google Sheets не відповідає.' }
  }
}
