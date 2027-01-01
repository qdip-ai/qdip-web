import { generateKeyPairSync } from 'node:crypto'
import { NextRequest, NextResponse } from 'next/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { attachSession } from '@/lib/qdip-oidc'
import { GET as readAccess, POST as writeAccess } from '../access/route'
import { GET, POST } from './route'

vi.mock('server-only', () => ({}))

const key = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' })
/** null: the tab does not exist yet. */
let tab: string[][] | null
/** The tab with what the manager sees; null: the owner has not set it yet. */
let access: string[][] | null
let writes: number
let down: boolean

/** Behaves as Google: applies a whole batch or nothing, and leaves out empty cells and rows at the end. */
const google = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
  const url = String(input)
  if (url === 'https://oauth2.googleapis.com/token') return Response.json({ access_token: 't', expires_in: 3600 })
  if (down) return new Response('', { status: 500 })
  const path = url.replace('https://sheets.googleapis.com/v4/spreadsheets/sheet-id-for-tests-only', '')
  if (path.startsWith('?fields='))
    return Response.json({
      sheets: [
        { properties: { sheetId: 0, title: 'Queue' } },
        ...(tab ? [{ properties: { sheetId: 5, title: 'План' } }] : []),
        ...(access ? [{ properties: { sheetId: 6, title: 'Доступ' } }] : []),
      ],
    })
  if (path === `/values/${encodeURIComponent('План')}?valueRenderOption=FORMATTED_VALUE`) {
    const values = tab!.map((row) => row.slice(0, row.findLastIndex(Boolean) + 1))
    return Response.json({ values: values.slice(0, values.findLastIndex((row) => row.length) + 1) })
  }
  if (path === `/values/${encodeURIComponent('Доступ')}?valueRenderOption=FORMATTED_VALUE`)
    return Response.json({ values: access })
  expect(path).toBe(':batchUpdate')
  const { requests } = JSON.parse(String(init.body))
  const added = requests.find((r: object) => 'addSheet' in r)?.addSheet.properties
  const { start, rows, fields } = requests.at(-1).updateCells
  if (added?.title === 'Доступ' || start.sheetId === 6) {
    expect(Boolean(added)).toBe(!access)
    access = rows.map((row: { values: { userEnteredValue: { stringValue: string } }[] }) =>
      row.values.map((cell) => cell.userEnteredValue.stringValue)
    )
    return Response.json({})
  }
  expect(Boolean(added)).toBe(!tab)
  expect(fields).toBe('userEnteredValue')
  expect(start).toEqual({ sheetId: added?.sheetId ?? 5, rowIndex: 0, columnIndex: 0 })
  tab ??= []
  rows.forEach((row: { values: { userEnteredValue?: { stringValue: string } }[] }, i: number) => {
    tab![i] = row.values.map((cell) => cell.userEnteredValue?.stringValue ?? '')
  })
  writes += 1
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
  new NextRequest('https://qdip.ai/api/publishing/plan', {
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
const load = async () => {
  const response = await GET(request(['qdip_pixel']))
  return { status: response.status, ...(await response.json()) }
}
const save = async (revision: string | null, body: object) => {
  const response = await POST(request(['qdip_pixel'], { revision, plan: body }))
  return { status: response.status, ...(await response.json()) }
}
/** The same as load and save, for a person who prepares posts. */
const managed = async (body?: object) => {
  const response = await (body ? POST(request(['qdip_smm'], body)) : GET(request(['qdip_smm'])))
  return { status: response.status, ...(await response.json()) }
}
const allow = (rights: object) => writeAccess(request(['qdip_pixel'], rights))
const task = (id: string, s: string, more: object = {}) => ({
  ...{ id, s, dir: 'so', title: `Block ${id}`, who: 'Ви', date: '2027-01-05', st: 'plan', note: '', x: null, y: null },
  ...more,
})
const plan = () => ({
  goal: { title: 'Goal', date: '2027-02-14' },
  metrics: [{ id: 'm1', title: 'Metric', now: null, goal: 10 }],
  stages: [
    { id: 's1', title: 'One', from: '2026-12-28', to: '2027-01-11', result: 'Result' },
    { id: 's2', title: 'Two', from: '', to: '', result: '' },
  ],
  tasks: [
    task('t1', 's1', { note: '=1+1\nsecond line', x: 0, y: 86 }),
    task('t2', 's1', { dir: 'qd' }),
    task('t3', 's2'),
  ],
})

beforeEach(() => {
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
  vi.spyOn(console, 'error').mockImplementation(() => {})
  google.mockClear()
  tab = null
  access = null
  writes = 0
  down = false
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('the marketing plan', () => {
  it('is open only to the owner, and only the panel may write', async () => {
    const body = { revision: null, plan: plan() }
    expect((await GET(request(null))).status).toBe(401)
    expect((await GET(request(['studio']))).status).toBe(403)
    expect((await POST(request(null, body))).status).toBe(401)
    expect((await POST(request(['studio'], body))).status).toBe(403)
    expect((await POST(request(['qdip_pixel'], body, { origin: 'https://studio.qdip.ai' }))).status).toBe(403)
    expect((await POST(request(['qdip_pixel'], body, { 'x-panel': '' }))).status).toBe(415)
    expect(google).not.toHaveBeenCalled()
  })

  it('can be changed by a person who prepares posts', async () => {
    expect((await POST(request(['qdip_smm'], { revision: null, plan: plan() }))).status).toBe(403)
    await save(null, plan())
    const seen = await managed()
    expect(seen).toMatchObject({ status: 200, owner: false, plan: plan() })
    expect((await managed({ revision: seen.revision, plan: plan() })).status).toBe(200)
  })

  it('creates the tab once and returns the same plan', async () => {
    expect(await load()).toEqual({ status: 200, plan: null, revision: null, owner: true, hidden: [] })
    const first = await save(null, plan())
    expect(first).toMatchObject({ status: 200, plan: plan() })
    expect(await load()).toEqual(first)
    expect((await save(null, plan())).status).toBe(409)
    expect(writes).toBe(1)
  })

  it('keeps the new order and leaves no old rows', async () => {
    const { revision } = await save(null, plan())
    const next = plan()
    next.stages.reverse()
    next.tasks = [next.tasks[2], next.tasks[0]]
    const saved = await save(revision, next)
    expect(saved).toMatchObject({ status: 200, plan: next })
    expect(await load()).toEqual(saved)
  })

  it('does not write over a change made in the sheet', async () => {
    const { revision } = await save(null, plan())
    tab![4][8] = 'готово'
    expect((await save(revision, plan())).status).toBe(409)
    expect(writes).toBe(1)
    const now = await load()
    expect(now.plan.tasks[0]).toMatchObject({ id: 't1', st: 'done' })
    expect((await save(now.revision, now.plan)).status).toBe(200)
  })

  it('accepts a row added by hand and a usual date', async () => {
    await save(null, plan())
    tab!.push(['t9', 'Блок', 'By hand', 's2', 'ServiceOps', 'ChatGPT', '', '5.01.2027', 'У плані', '', '', '', '', ''])
    expect((await load()).plan.tasks.at(-1)).toMatchObject({ id: 't9', date: '2027-01-05', who: 'ChatGPT' })
  })

  it.each([
    ['an unknown word', () => (tab![5][8] = 'maybe')],
    ['an unknown type', () => (tab![5][1] = 'Note')],
    ['a missing stage', () => (tab![5][3] = 's9')],
    ['an impossible date', () => (tab![5][7] = 'soon')],
    ['a repeated id', () => (tab![6][0] = 't1')],
    ['a text outside the columns', () => (tab![5][14] = 'mine')],
    ['a renamed column', () => (tab![0][2] = 'Name')],
    ['a deleted header', () => tab!.shift()],
  ])('stops and changes nothing on %s', async (_, spoil) => {
    const { revision } = await save(null, plan())
    spoil()
    const before = structuredClone(tab)
    expect((await load()).status).toBe(422)
    expect((await save(revision, plan())).status).toBe(422)
    expect(tab).toEqual(before)
  })

  it('refuses a wrong plan and reports when Google does not answer', async () => {
    expect((await save(null, { ...plan(), tasks: [task('t1', 'nowhere')] })).status).toBe(422)
    expect((await save(null, { ...plan(), tasks: [task('t1', 's1', { date: '2027-02-30' })] })).status).toBe(422)
    down = true
    expect((await load()).status).toBe(502)
    expect((await save(null, plan())).status).toBe(502)
    vi.stubEnv('PUBLISHING_GOOGLE_ACCOUNT', '')
    expect((await load()).status).toBe(503)
    expect(writes).toBe(0)
  })

  describe('for a manager', () => {
    const START = { so: true, qd: true, di: false, posts: false }
    const personal = () => ({
      ...plan(),
      tasks: [...plan().tasks, task('mine', 's2', { dir: 'di', title: 'Secret', x: 0, y: 86 })],
    })
    beforeEach(() => save(null, personal()))

    it('never sends what the owner hides', async () => {
      const seen = await managed()
      expect(seen.plan).toEqual(plan())
      expect(seen.hidden).toEqual(['di'])
      expect(JSON.stringify(seen)).not.toContain('Secret')
      expect((await load()).plan).toEqual(personal())
      await allow({ ...START, qd: false })
      expect((await managed()).plan.tasks.map((t: { id: string }) => t.id)).toEqual(['t1', 't3'])
      await allow({ ...START, di: true })
      expect((await managed()).plan).toEqual(personal())
    })

    it('keeps hidden blocks when the manager saves', async () => {
      const { revision } = await managed()
      const next = plan()
      next.tasks = [next.tasks[2]]
      const saved = await managed({ revision, plan: next })
      expect(saved).toMatchObject({ status: 200, plan: next })
      expect(JSON.stringify(saved)).not.toContain('Secret')
      expect(await managed()).toEqual(saved)
      const whole = (await load()).plan.tasks
      expect(whole).toHaveLength(2)
      expect(whole).toContainEqual(personal().tasks[3])
    })

    it('refuses to remove a stage with hidden blocks, to take their id or to write into a hidden direction', async () => {
      const { revision } = await managed()
      const before = structuredClone(tab)
      const stage = { ...plan(), stages: [plan().stages[0]], tasks: plan().tasks.slice(0, 2) }
      expect((await managed({ revision, plan: stage })).status).toBe(422)
      const same = { ...plan(), tasks: [...plan().tasks, task('mine', 's1')] }
      expect((await managed({ revision, plan: same })).status).toBe(422)
      const hidden = { ...plan(), tasks: [...plan().tasks, task('new', 's1', { dir: 'di' })] }
      expect((await managed({ revision, plan: hidden })).status).toBe(403)
      expect(tab).toEqual(before)
    })

    it('cannot save a plan opened before the rights were changed', async () => {
      const narrow = await managed()
      await allow({ ...START, di: true })
      expect((await managed({ revision: narrow.revision, plan: narrow.plan })).status).toBe(409)
      const wide = await managed()
      await allow(START)
      expect((await managed({ revision: wide.revision, plan: wide.plan })).status).toBe(409)
      expect((await load()).plan).toEqual(personal())
    })

    it('lets only the owner read and change the rights', async () => {
      expect((await readAccess(request(null))).status).toBe(401)
      expect((await readAccess(request(['qdip_smm']))).status).toBe(403)
      expect((await writeAccess(request(['qdip_smm'], { ...START, di: true }))).status).toBe(403)
      expect((await writeAccess(request(['qdip_pixel'], START, { origin: 'https://studio.qdip.ai' }))).status).toBe(403)
      expect((await allow({ ...START, di: 'yes' })).status).toBe(422)
      expect(access).toBeNull()
      expect(await (await readAccess(request(['qdip_pixel']))).json()).toEqual({ rights: START })
      expect((await allow({ ...START, posts: true })).status).toBe(200)
      expect(access).toContainEqual(['di', 'Особисте', 'Ні'])
      expect(await (await readAccess(request(['qdip_pixel']))).json()).toEqual({ rights: { ...START, posts: true } })
    })

    it('hides whatever is not clear in the sheet and shows nothing when it cannot be read', async () => {
      access = [['ID'], ['so', '', 'Так'], ['qd', '', 'мабуть'], ['di', '', 'Ні'], ['di', '', 'Так']]
      expect((await managed()).hidden).toEqual(['qd', 'di'])
      down = true
      const failed = await managed()
      expect(failed.status).toBe(502)
      expect(failed.plan).toBeUndefined()
    })
  })
})
