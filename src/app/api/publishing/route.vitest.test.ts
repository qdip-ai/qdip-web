import { generateKeyPairSync } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachSession } from '@/lib/qdip-oidc'
import { GET, POST } from './route'

vi.mock('server-only', () => ({}))

const HEADER = [
  ...['Status', 'Caption', 'Media URL', 'Media ID', 'Published at', 'Notes', 'Scheduled at (Warsaw)', 'Format'],
  ...['Container ID', 'Alt text', 'Weekday', 'Time slot', 'Post ID', 'Carousel slide 2 URL', 'Carousel slide 3 URL'],
  ...['Carousel slide 4 URL', 'Carousel slide 5 URL', 'Carousel asset status'],
]
const drive = (n: number) => `https://drive.usercontent.google.com/download?id=${String(n).repeat(24)}&export=download`
let table: string[][]
let writes: { range: string; values: string[][] }[][]
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })

const google = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input)
  if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 't', expires_in: 3600 })
  if (!url.startsWith('https://sheets.googleapis.com/v4/spreadsheets/sheet-id-for-tests-only/values'))
    throw new Error(url)
  if (!url.endsWith(':batchUpdate')) return Response.json({ values: table })
  const { data, valueInputOption } = JSON.parse(String(init.body))
  expect(valueInputOption).toBe('RAW')
  writes.push(data)
  for (const { range, values } of data) {
    const [, column, line] = /^Queue!([A-Z])(\d+)$/.exec(range)!
    table[Number(line) - 1][column.charCodeAt(0) - 65] = values[0][0]
  }
  return Response.json({})
})

type Roles = Parameters<typeof attachSession>[2]['roles']
function cookie(roles: Roles) {
  const response = NextResponse.json({})
  attachSession(response, new NextRequest('https://qdip.ai/'), {
    sub: 'owner',
    issuer: 'https://identity.example.test',
    clientId: 'test-client',
    projectId: '123456789',
    organizationId: '987654321',
    expiresAt: Math.floor(Date.now() / 1000) + 900,
    roles,
  })
  return response.cookies
    .getAll()
    .map(({ name, value }) => `${name}=${value}`)
    .join('; ')
}
const request = (roles: Roles | null, body?: unknown, extra: Record<string, string> = {}) =>
  new NextRequest('https://qdip.ai/api/publishing', {
    method: body === undefined ? 'GET' : 'POST',
    body: body === undefined ? undefined : JSON.stringify(body),
    headers: {
      host: 'qdip.ai',
      ...(roles ? { cookie: cookie(roles) } : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json', 'x-panel': '1' }),
      ...extra,
    },
  })
const posts = async () => {
  const body = await (await GET(request(['qdip_pixel']))).json()
  return Object.fromEntries(body.posts.map((post: { id: string }) => [post.id, post]))
}
const send = async (body: object) => {
  const response = await POST(request(['qdip_pixel'], body))
  return { status: response.status, ...(await response.json()) }
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-31T12:00:00Z'), toFake: ['Date'] })
  for (const [name, value] of Object.entries({
    QDIP_AUTH_COOKIE_SECRET: 'test-cookie-signing-secret-longer-than-32-characters',
    ZITADEL_ISSUER: 'https://identity.example.test',
    ZITADEL_CLIENT_ID: 'test-client',
    ZITADEL_QDIP_PROJECT_ID: '123456789',
    ZITADEL_QDIP_ORGANIZATION_ID: '987654321',
    PUBLISHING_SHEET_ID: 'sheet-id-for-tests-only',
    PUBLISHING_GOOGLE_ACCOUNT: JSON.stringify({ client_email: 'panel@example.test', private_key: key }),
  }))
    vi.stubEnv(name, value)
  vi.stubGlobal('fetch', google)
  google.mockClear()
  writes = []
  const row = (status: string, id: string, at: string, kind = 'IMAGE', more: Record<string, string> = {}) =>
    HEADER.map(
      (name) =>
        ({
          Status: status,
          Caption: `Text ${id}`,
          'Media URL': drive(1),
          Notes: 'old note',
          'Post ID': id,
          Format: kind,
          'Scheduled at (Warsaw)': at,
          ...more,
        })[name] ?? ''
    )
  table = [
    HEADER,
    row('PUBLISHED', 'P-1', '2026-12-20 09:00', 'IMAGE', { 'Media ID': '17' }),
    row('DRAFT', 'P-2', '2027-01-05 19:00'),
    row('READY', 'P-3', '2027-01-07 19:00', 'REELS'),
    row('PROCESSING', 'P-4', '2026-12-31 14:00', 'REELS', { 'Container ID': '9' }),
    row('DRAFT', 'P-5', '', 'CAROUSEL', { 'Carousel slide 2 URL': drive(2), Notes: `6-й слайд: ${drive(6)}. Далі` }),
  ]
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('publishing queue', () => {
  it('is closed without the owner role and never asks Google then', async () => {
    const decision = { id: 'P-2', mark: '0'.repeat(12), action: 'approve' }
    expect((await GET(request(null))).status).toBe(401)
    expect((await POST(request(null, decision))).status).toBe(401)
    expect((await GET(request(['studio']))).status).toBe(403)
    expect((await POST(request(['studio'], decision))).status).toBe(403)
    expect((await GET(request(['qdip_pixel'], undefined, { host: 'studio.qdip.ai' }))).status).toBe(403)
    expect((await POST(request(['qdip_pixel'], decision, { 'x-panel': '' }))).status).toBe(415)
    expect((await POST(request(['qdip_pixel'], decision, { 'content-type': 'text/plain' }))).status).toBe(415)
    expect(google).not.toHaveBeenCalled()
  })

  it('reads the sheet as it is', async () => {
    const all = await posts()
    expect(['P-1', 'P-2', 'P-3', 'P-4', 'P-5'].map((id) => all[id].state)).toEqual([
      'done',
      'wait',
      'ok',
      'busy',
      'wait',
    ])
    expect(all['P-5']).toMatchObject({ at: null, media: ['1', '2', '6'].map((n) => n.repeat(24)), unchecked: true })
  })

  it('approves: DRAFT becomes READY in the same row and the old notes stay', async () => {
    const { mark } = (await posts())['P-2']
    expect(await send({ id: 'P-2', mark, action: 'approve' })).toMatchObject({ status: 200, post: { state: 'ok' } })
    expect(writes).toEqual([
      [
        { range: 'Queue!A3', values: [['READY']] },
        { range: 'Queue!F3', values: [[`ПОГОДЖЕНО • 2026-12-31 13:00 • власник у панелі • версія ${mark}\nold note`]] },
      ],
    ])
  })

  it('asks again when the text was changed after the approval', async () => {
    const { mark } = (await posts())['P-2']
    await send({ id: 'P-2', mark, action: 'approve' })
    table[2][1] = 'Another text'
    table[2][5] = `Later note\n${table[2][5]}`
    expect((await posts())['P-2']).toMatchObject({ state: 'wait', changed: true })
    expect((await send({ id: 'P-2', mark, action: 'approve' })).status).toBe(409)
  })

  it('returns a post for changes and shows the note until the post is different', async () => {
    const { mark } = (await posts())['P-3']
    await send({ id: 'P-3', mark, action: 'revise', note: '=Збільшити\n напис' })
    expect(table[3][0]).toBe('DRAFT')
    expect((await posts())['P-3']).toMatchObject({ state: 'fix', note: '=Збільшити напис' })
    table[3][1] = 'New text'
    expect((await posts())['P-3']).toMatchObject({ state: 'wait', note: '' })
  })

  it('moves the date with its weekday and slot and keeps the status', async () => {
    const { mark } = (await posts())['P-3']
    expect(await send({ id: 'P-3', mark, action: 'move', at: '2027-01-10 13:00' })).toMatchObject({
      status: 200,
      post: { state: 'ok', at: '2027-01-10 13:00' },
    })
    expect([table[3][0], table[3][6], table[3][10], table[3][11]]).toEqual(['READY', '2027-01-10 13:00', 'Нд', '13:00'])
  })

  it('writes nothing for a published or running post, a near or wrong date, an unknown post', async () => {
    const all = await posts()
    const mark = (id: string) => all[id].mark
    const cases: [object, number][] = [
      [{ id: 'P-1', mark: mark('P-1'), action: 'reset' }, 409],
      [{ id: 'P-4', mark: mark('P-4'), action: 'approve' }, 409],
      [{ id: 'P-5', mark: mark('P-5'), action: 'approve' }, 422],
      [{ id: 'P-5', mark: mark('P-5'), action: 'approve', at: '2026-12-31 16:59' }, 422],
      [{ id: 'P-2', mark: mark('P-2'), action: 'move', at: '2026-12-31 14:30' }, 422],
      [{ id: 'P-2', mark: mark('P-2'), action: 'move', at: '2027-02-30 10:00' }, 422],
      [{ id: 'P-2', mark: mark('P-2'), action: 'revise' }, 422],
      [{ id: 'P-2', mark: mark('P-2'), action: 'publish' }, 422],
      [{ id: 'P-9', mark: mark('P-2'), action: 'approve' }, 404],
    ]
    for (const [body, status] of cases) expect([body, (await send(body)).status]).toEqual([body, status])
    expect(writes).toEqual([])
  })

  it('says when the sheet is not connected, fails or has unclear columns', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    table[0] = HEADER.map((name) => (name === 'Status' ? 'State' : name))
    expect((await GET(request(['qdip_pixel']))).status).toBe(502)
    vi.stubEnv('PUBLISHING_GOOGLE_ACCOUNT', '')
    expect((await GET(request(['qdip_pixel']))).status).toBe(503)
  })
})
