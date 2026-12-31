import { createHash, generateKeyPairSync } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachSession } from '@/lib/qdip-oidc'
import { GET as panelAccess } from '../panel-access/route'
import { GET as ownerAccess } from '../owner-access/route'
import { GET, POST } from './route'

vi.mock('server-only', () => ({}))

const HEADER = [
  ...['Status', 'Caption', 'Media URL', 'Media ID', 'Published at', 'Notes', 'Scheduled at (Warsaw)', 'Format'],
  ...['Container ID', 'Alt text', 'Weekday', 'Time slot', 'Post ID', 'Carousel slide 2 URL', 'Carousel slide 3 URL'],
  ...['Carousel slide 4 URL', 'Carousel slide 5 URL', 'Carousel asset status', 'Carousel child IDs'],
]
const drive = (n: number) => `https://drive.usercontent.google.com/download?id=${String(n).repeat(24)}&export=download`
/** sha256 of the kind, text, alt text and files of P-2. */
const APPROVED = createHash('sha256')
  .update(JSON.stringify(['IMAGE', 'Text P-2', '', ['1'.repeat(24)], [drive(1), '', '', '', '']]))
  .digest('hex')
  .slice(0, 12)
let table: string[][]
let beforeWrite: (() => void) | undefined
let writes: { id: string; sent: Record<string, string> }[]
let marks: Map<number, string[]>
let beforeMark: (() => void) | undefined
const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })

const google = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input)
  if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 't', expires_in: 3600 })
  const base = 'https://sheets.googleapis.com/v4/spreadsheets/sheet-id-for-tests-only'
  if (!url.startsWith(base)) throw new Error(url)
  const path = url.slice(base.length)
  const body = init.body ? JSON.parse(String(init.body)) : {}
  // Marks hold the row object itself, as Google keeps them with a row that is moved.
  const marked = (filter: { developerMetadataLookup: { metadataId: number } }) =>
    table.filter((line) => line === marks.get(filter.developerMetadataLookup.metadataId))
  if (path.startsWith('/values/Queue!')) return Response.json({ values: table })
  if (path.startsWith('?fields=')) return Response.json({ sheets: [{ properties: { sheetId: 7, title: 'Queue' } }] })
  if (path === ':batchUpdate') {
    const [{ createDeveloperMetadata: create, deleteDeveloperMetadata: remove }] = body.requests
    if (create) {
      const { metadataId, location } = create.developerMetadata
      expect(location.dimensionRange).toMatchObject({ sheetId: 7, dimension: 'ROWS' })
      beforeMark?.()
      marks.set(metadataId, table[location.dimensionRange.startIndex])
    } else marks.delete(remove.dataFilter.developerMetadataLookup.metadataId)
    return Response.json({})
  }
  if (path === '/values:batchGetByDataFilter') {
    const header = body.dataFilters[0].a1Range === 'Queue!1:1'
    const values = header ? [[...table[0]]] : marked(body.dataFilters[0]).map((line) => [...line])
    if (!header) beforeWrite?.()
    return Response.json({ valueRanges: values.length ? [{ valueRange: { values } }] : [] })
  }
  expect(path).toBe('/values:batchUpdateByDataFilter')
  expect(body.valueInputOption).toBe('RAW')
  const [line] = marked(body.data[0].dataFilter)
  const sent: Record<string, string> = {}
  body.data[0].values[0].forEach((value: string | null, i: number) => {
    if (value !== null) line[i] = sent[HEADER[i]] = value
  })
  writes.push({ id: line[12], sent })
  return Response.json({ responses: [{ updatedData: { values: [line] } }] })
})

type Roles = Parameters<typeof attachSession>[2]['roles']
function cookie(roles: Roles, displayName?: string) {
  const response = NextResponse.json({})
  attachSession(response, new NextRequest('https://qdip.ai/'), {
    sub: 'owner',
    issuer: 'https://identity.example.test',
    clientId: 'test-client',
    projectId: '123456789',
    organizationId: '987654321',
    expiresAt: Math.floor(Date.now() / 1000) + 900,
    roles,
    displayName,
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
      ...(body === undefined
        ? {}
        : { 'content-type': 'application/json', 'x-panel': '1', origin: 'https://gez.qdip.ai' }),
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
  beforeWrite = undefined
  beforeMark = undefined
  marks = new Map()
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
    [...HEADER],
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
    const decision = { id: 'P-2', revision: '0'.repeat(16), action: 'approve' }
    expect((await GET(request(null))).status).toBe(401)
    expect((await POST(request(null, decision))).status).toBe(401)
    expect((await GET(request(['studio']))).status).toBe(403)
    expect((await POST(request(['studio'], decision))).status).toBe(403)
    expect((await GET(request(['qdip_pixel'], undefined, { host: 'studio.qdip.ai' }))).status).toBe(403)
    expect((await POST(request(['qdip_pixel'], decision, { 'x-panel': '' }))).status).toBe(415)
    expect((await POST(request(['qdip_pixel'], decision, { 'content-type': 'text/plain' }))).status).toBe(415)
    expect(google).not.toHaveBeenCalled()
  })

  describe('for a person who prepares posts', () => {
    const smm = { cookie: '' }
    beforeEach(() => (smm.cookie = cookie(['qdip_smm'], 'Ada • власник у панелі')))
    const act = async (id: string, body: object) => {
      const { revision } = (await posts())[id]
      const response = await POST(request(null, { id, revision, ...body }, smm))
      return { status: response.status, ...(await response.json()) }
    }

    it('opens the panel but not costs and statistics', async () => {
      const list = await GET(request(null, undefined, smm))
      expect(list.status).toBe(200)
      expect((await list.json()).owner).toBe(false)
      expect((await (await GET(request(['qdip_pixel']))).json()).owner).toBe(true)
      expect((await (await GET(request(['qdip_smm', 'qdip_pixel']))).json()).owner).toBe(true)
      expect(panelAccess(request(null, undefined, smm)).status).toBe(204)
      expect(panelAccess(request(['qdip_pixel'])).status).toBe(204)
      expect(panelAccess(request(['studio', 'observatory_admin'])).status).toBe(403)
      expect(panelAccess(request(null)).status).toBe(401)
      expect(panelAccess(request(null, undefined, { ...smm, host: 'studio.qdip.ai' })).status).toBe(403)
      expect(ownerAccess(request(null, undefined, smm)).status).toBe(403)
    })

    it('does not see or change personal posts', async () => {
      table[2][12] = 'DI-07'
      const { revision } = (await posts())['DI-07']
      const body = await (await GET(request(null, undefined, smm))).json()
      expect(body.posts.map((post: { id: string }) => post.id)).not.toContain('DI-07')
      expect(body.posts.length).toBe(Object.keys(await posts()).length - 1)
      const change = { id: 'DI-07', revision, action: 'revise', note: 'x' }
      expect((await POST(request(null, change, smm))).status).toBe(404)
      expect(writes).toEqual([])
      expect((await send(change)).status).toBe(200)
    })

    it('records who wrote an edit and lets the owner decide', async () => {
      const fixed = await act('P-2', { action: 'revise', note: 'Better picture' })
      expect(fixed).toMatchObject({ status: 200, post: { state: 'fix', note: 'Better picture' } })
      expect(fixed.post.by).toBe('SMM Ada власник у панелі')
      expect((await act('P-2', { action: 'move', at: '2027-01-09 19:00' })).status).toBe(200)
      expect((await act('P-2', { action: 'reset' })).post).toMatchObject({ state: 'wait', by: '' })
      const { revision } = (await posts())['P-2']
      expect((await send({ id: 'P-2', revision, action: 'approve' })).status).toBe(200)
    })

    it('cannot approve or change what the owner decided', async () => {
      expect((await act('P-2', { action: 'approve' })).status).toBe(403)
      const { revision } = (await posts())['P-2']
      await send({ id: 'P-2', revision, action: 'revise', note: 'Owner note' })
      writes = []
      expect((await posts())['P-2'].by).toBe('власник')
      expect((await act('P-2', { action: 'revise', note: 'x' })).status).toBe(403)
      expect((await act('P-2', { action: 'reset' })).status).toBe(403)
      for (const action of ['revise', 'reset', 'move'])
        expect((await act('P-3', { action, note: 'x', at: '2027-01-09 19:00' })).status).toBe(403)
      expect(writes).toEqual([])
      expect((await posts())['P-3'].state).toBe('ok')
    })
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
    expect(all['P-5']).toMatchObject({
      at: null,
      media: ['1', '2', '6'].map((n) => n.repeat(24)),
      blocked: 'У каруселі 6 слайдів, а публікація підтримує рівно 5.',
    })
  })

  it('approves: DRAFT becomes READY in the same row and the old notes stay', async () => {
    const { revision } = (await posts())['P-2']
    expect(await send({ id: 'P-2', revision, action: 'approve' })).toMatchObject({ status: 200, post: { state: 'ok' } })
    const Notes = `ПОГОДЖЕНО • 2026-12-31 13:00 • власник у панелі • версія ${APPROVED}\nold note`
    expect(writes).toEqual([{ id: 'P-2', sent: { Status: 'READY', Notes } }])
    expect(marks.size).toBe(0)
  })

  it('asks again when the text was changed after the approval', async () => {
    const { revision } = (await posts())['P-2']
    await send({ id: 'P-2', revision, action: 'approve' })
    table[2][1] = 'Another text'
    table[2][5] = `Later note\n${table[2][5]}`
    expect((await posts())['P-2']).toMatchObject({ state: 'wait', changed: true })
    expect((await send({ id: 'P-2', revision, action: 'approve' })).status).toBe(409)
  })

  it('reads an explicit stop from the notes of a draft and nothing else', async () => {
    const hold = async (notes: string) => {
      table[2][5] = notes
      return (await posts())['P-2'].hold
    }
    expect(await hold('P-2 • HOLD / НЕ ПУБЛІКУВАТИ • 26.12 власник підтвердив: дубль')).toBe(true)
    expect(await hold('ЗНЯТО • 2026-12-31 13:00 • власник у панелі • версія 0123456789ab\nHOLD / НЕ ПУБЛІКУВАТИ')).toBe(
      true
    )
    expect(await hold('')).toBe(false)
    expect(await hold('Знято з HOLD / НЕ ПУБЛІКУВАТИ • можна погоджувати')).toBe(false)
    const words = 'ДООПРАЦЮВАТИ • 2026-12-31 13:00 • власник у панелі • версія 0123456789ab • HOLD / НЕ ПУБЛІКУВАТИ'
    expect(await hold(words)).toBe(false)
    table[2][0] = 'READY'
    expect(await hold('P-2 • HOLD / НЕ ПУБЛІКУВАТИ')).toBe(false)
  })

  it('says that the publisher may still take a post that is not ready any more, and lets the owner stop it', async () => {
    const before = await posts()
    expect(['P-1', 'P-2', 'P-3'].map((id) => before[id].approved)).toEqual([false, false, true])
    table[3][2] = 'https://example.test/file.jpg'
    const { state, approved, changed, blocked, revision } = (await posts())['P-3']
    expect([state, approved, changed]).toEqual(['wait', true, false])
    expect(blocked).not.toBe('')
    expect(await send({ id: 'P-3', revision, action: 'reset' })).toMatchObject({
      status: 200,
      post: { approved: false },
    })
    expect(table[3][0]).toBe('DRAFT')
  })

  it('returns a post for changes and shows the note until the post is different', async () => {
    const { revision } = (await posts())['P-3']
    await send({ id: 'P-3', revision, action: 'revise', note: '=Збільшити\n напис' })
    expect(table[3][0]).toBe('DRAFT')
    expect((await posts())['P-3']).toMatchObject({ state: 'fix', note: '=Збільшити напис' })
    table[3][1] = 'New text'
    expect((await posts())['P-3']).toMatchObject({ state: 'wait', note: '' })
  })

  it('moves the date with its weekday and slot and keeps the status', async () => {
    const { revision } = (await posts())['P-3']
    expect(await send({ id: 'P-3', revision, action: 'move', at: '2027-01-10 13:00' })).toMatchObject({
      status: 200,
      post: { state: 'ok', at: '2027-01-10 13:00' },
    })
    expect([table[3][0], table[3][6], table[3][10], table[3][11]]).toEqual(['READY', '2027-01-10 13:00', 'Нд', '13:00'])
  })

  it('writes nothing for a published or running post, a near or wrong date, an unknown post', async () => {
    const all = await posts()
    const revision = (id: string) => all[id].revision
    const cases: [object, number][] = [
      [{ id: 'P-1', revision: revision('P-1'), action: 'reset' }, 409],
      [{ id: 'P-4', revision: revision('P-4'), action: 'approve' }, 409],
      [{ id: 'P-5', revision: revision('P-5'), action: 'approve' }, 422],
      [{ id: 'P-5', revision: revision('P-5'), action: 'approve', at: '2026-12-31 16:59' }, 422],
      [{ id: 'P-2', revision: revision('P-2'), action: 'move', at: '2026-12-31 14:30' }, 422],
      [{ id: 'P-2', revision: revision('P-2'), action: 'move', at: '2027-02-30 10:00' }, 422],
      [{ id: 'P-2', revision: revision('P-2'), action: 'revise' }, 422],
      [{ id: 'P-2', revision: revision('P-2'), action: 'publish' }, 422],
      [{ id: 'P-9', revision: revision('P-2'), action: 'approve' }, 404],
    ]
    for (const [body, status] of cases) expect([body, (await send(body)).status]).toEqual([body, status])
    expect(writes).toEqual([])
  })

  it('does not approve what the publisher would skip', async () => {
    const storage = (n: number) => `https://qdip-reel-storage-sandbox.up.railway.app/a/${n}.jpg`
    const five = (link: (n: number) => string, assets: string, notes = '') => {
      const line = table[5]
      line[2] = link(1)
      for (const n of [2, 3, 4, 5]) line[11 + n] = link(n)
      line[5] = notes
      line[17] = assets
    }
    const at = '2027-01-10 19:00'
    const approve = async () =>
      (await send({ id: 'P-5', revision: (await posts())['P-5'].revision, action: 'approve', at })).status
    expect(await approve()).toBe(422)
    five(storage, 'VERIFIED', `6-й слайд: ${drive(6)}.`)
    expect(await approve()).toBe(422)
    five(storage, 'BLOCKED')
    expect(await approve()).toBe(422)
    five(drive, 'VERIFIED')
    expect(await approve()).toBe(422)
    five(storage, 'VERIFIED')
    table[5][15] = ''
    expect(await approve()).toBe(422)
    five(storage, 'VERIFIED')
    for (const bad of ['5!bad.jpg', '5.jpg?v=2', '5.jpg#x', '../5.jpg']) {
      five(storage, 'VERIFIED')
      table[5][16] = `https://qdip-reel-storage-sandbox.up.railway.app/a/${bad}`
      expect([bad, await approve()]).toEqual([bad, 422])
    }
    five(storage, 'VERIFIED')
    table[5][7] = 'STORY'
    expect(await approve()).toBe(422)
    expect(writes).toEqual([])
    table[5][7] = 'CAROUSEL'
    expect(await approve()).toBe(200)
  })

  it('treats a row with child ids as taken by the publisher', async () => {
    table[3][18] = '1,2,3,4,5'
    const post = (await posts())['P-3']
    expect(post.state).toBe('busy')
    expect((await send({ id: 'P-3', revision: post.revision, action: 'reset' })).status).toBe(409)
  })

  it('refuses a decision about a row that looks different now, whichever cell changed', async () => {
    const { revision } = (await posts())['P-2']
    for (const [column, value] of [
      [0, 'READY'],
      [6, '2027-01-06 19:00'],
      [9, 'New alt'],
      [17, 'VERIFIED'],
    ] as const) {
      const before = table[2][column]
      table[2][column] = value
      expect((await send({ id: 'P-2', revision, action: 'reset' })).status).toBe(409)
      table[2][column] = before
    }
    expect(writes).toEqual([])
    await send({ id: 'P-2', revision, action: 'approve' })
    table[2][9] = 'New alt'
    expect((await posts())['P-2']).toMatchObject({ state: 'wait', changed: true })
  })

  it('writes into the same post when rows move after the check', async () => {
    const { revision } = (await posts())['P-2']
    const other = [...table[3]]
    beforeWrite = () => ([table[2], table[3]] = [table[3], table[2]])
    expect((await send({ id: 'P-2', revision, action: 'approve' })).status).toBe(200)
    expect(table[2]).toEqual(other)
    expect([table[3][12], table[3][0]]).toEqual(['P-2', 'READY'])
  })

  it.each([
    ['rows moved', () => ([table[2], table[3]] = [table[3], table[2]])],
    ['a row was added above', () => table.splice(1, 0, [...table[1]])],
    ['the publisher took the post', () => (table[2][0] = 'PROCESSING')],
    ['the text was edited', () => (table[2][1] = 'Edited')],
    ['columns were moved', () => table.forEach((line) => ([line[0], line[1]] = [line[1], line[0]]))],
  ])('writes nothing at all when %s before the row was marked', async (_, change) => {
    const { revision } = (await posts())['P-2']
    let expected = ''
    beforeMark = () => {
      change()
      expected = JSON.stringify(table)
    }
    expect((await send({ id: 'P-2', revision, action: 'approve' })).status).toBe(409)
    expect(writes).toEqual([])
    expect(JSON.stringify(table)).toBe(expected)
    expect(marks.size).toBe(0)
  })

  it('leaves a post alone while the publisher may be taking it, except for stopping it', async () => {
    table[3][6] = '2026-12-31 14:59'
    const { revision } = (await posts())['P-3']
    const at = '2027-01-10 19:00'
    expect((await send({ id: 'P-3', revision, action: 'move', at })).status).toBe(409)
    expect((await send({ id: 'P-3', revision, action: 'approve', at })).status).toBe(409)
    expect(writes).toEqual([])
    expect((await send({ id: 'P-3', revision, action: 'reset' })).status).toBe(200)
    expect(table[3][0]).toBe('DRAFT')
    // The time has passed and the publisher will not take it any more.
    table[3][0] = 'READY'
    table[3][6] = '2026-12-31 12:59'
    const late = (await posts())['P-3'].revision
    expect((await send({ id: 'P-3', revision: late, action: 'move', at })).status).toBe(200)
  })

  it('does not report success when the same row changed at the last moment', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { revision } = (await posts())['P-2']
    beforeWrite = () => (table[2][1] = 'Edited')
    expect((await send({ id: 'P-2', revision, action: 'approve' })).status).toBe(409)
  })

  it('shows no foreign links and does not take files from the words of the owner', async () => {
    const links = [
      'https://evil.example/x.jpg',
      `https://qdip-reel-storage-sandbox.up.railway.app/a"><i>.jpg`,
      `https://drive.google.com/uc?id=${'1'.repeat(24)}"><i>`,
      `https://drive.google.com.evil.example/uc?id=${'1'.repeat(24)}`,
      `https://u:p@drive.google.com/uc?id=${'1'.repeat(24)}`,
      'javascript:alert(1)',
    ]
    for (const link of links) {
      table[2][2] = link
      const [media = ''] = (await posts())['P-2'].media
      expect(media).not.toMatch(/["<>]|evil|javascript|u:p/)
    }
    table[2][12] = '"><i>'
    expect((await posts())['row-3']).toBeDefined()
    const { revision } = (await posts())['P-5']
    await send({ id: 'P-5', revision, action: 'revise', note: `6-й слайд: ${drive(9)} замінити` })
    expect((await posts())['P-5']).toMatchObject({ state: 'fix', media: ['1', '2', '6'].map((n) => n.repeat(24)) })
  })

  it('keeps long notes whole and refuses when there is no room', async () => {
    table[2][5] = 'x'.repeat(48_990)
    const { revision } = (await posts())['P-2']
    expect((await send({ id: 'P-2', revision, action: 'approve' })).status).toBe(422)
    expect(writes).toEqual([])
  })

  it('takes decisions only from the panel address', async () => {
    const body = { id: 'P-2', revision: (await posts())['P-2'].revision, action: 'approve' }
    for (const origin of ['https://studio.qdip.ai', 'https://qdip.ai', 'https://gez.qdip.ai.evil.example', 'null', ''])
      expect((await POST(request(['qdip_pixel'], body, { origin }))).status).toBe(403)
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
