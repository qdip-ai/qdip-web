import 'server-only'

import { randomInt } from 'node:crypto'
import { z } from 'zod'
import { digest, NotConnected, sheets } from '@/lib/publishing-queue'

/**
 * The owner's marketing plan. It lives in its own tab of the publishing sheet, one row for every stage and block, in
 * words a person can read, so that the plan can also be changed there. The order of the rows is the order of the plan.
 */
const TAB = 'План'
const HEADER = [
  ...['ID', 'Тип', 'Назва', 'Етап', 'Напрям', 'Хто', 'Початок', 'Кінець', 'Стан', 'Нотатка', 'Зараз', 'Ціль'],
  ...['X', 'Y'],
]
export const DIRECTIONS = { so: 'ServiceOps', qd: 'QDIP', di: 'Особисте' } as const
const STATES = { plan: 'У плані', work: 'У роботі', done: 'Готово', stop: 'Стоїть' } as const

const id = z.string().regex(/^[\w-]{1,40}$/)
const title = z.string().trim().min(1).max(120)
const note = z
  .string()
  .max(2000)
  .transform((text) => text.replace(/\r\n?/g, '\n'))
const date = z
  .string()
  .regex(/^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/)
  .refine((day) => {
    // A refinement runs even when the pattern did not match.
    const time = Date.parse(`${day}T00:00:00Z`)
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(day)
  })
const day = date.or(z.literal(''))
const count = z.number().int().min(0).max(1_000_000)
const place = z.number().int().min(0).max(10_000).nullable()

const goalSchema = z.object({ title, date }).strict()
const metricSchema = z.object({ id, title, now: count.nullable(), goal: count.min(1) }).strict()
const stageSchema = z.object({ id, title, from: day, to: day, result: note }).strict()
const taskSchema = z
  .object({
    ...{ id, s: id, title, date: day, note, x: place, y: place },
    dir: z.enum(['so', 'qd', 'di']),
    who: z.enum(['Ви', 'ChatGPT', 'Claude']),
    st: z.enum(['plan', 'work', 'done', 'stop']),
  })
  .strict()
const planSchema = z
  .object({
    goal: goalSchema,
    metrics: z.array(metricSchema).max(8),
    stages: z.array(stageSchema).min(1).max(20),
    tasks: z.array(taskSchema).max(200),
  })
  .strict()
  .refine(({ metrics, stages, tasks }) => {
    const ids = [...metrics, ...stages, ...tasks].map((item) => item.id)
    return new Set(ids).size === ids.length && tasks.every((task) => stages.some((stage) => stage.id === task.s))
  })
export type Plan = z.infer<typeof planSchema>
export type Direction = keyof typeof DIRECTIONS

/** `revision` is null only when the tab does not exist yet. */
export const saveSchema = z
  .object({
    revision: z
      .string()
      .regex(/^[0-9a-f]{16}$/)
      .nullable(),
    plan: planSchema,
  })
  .strict()

type Failure = { status: 403 | 409 | 422 | 502 | 503; reason: string }
export type PlanResult = { status: 200; plan: Plan | null; revision: string | null } | Failure

class Unclear extends Error {}

const line = (cells: Partial<Record<string, string | number | null>>) => HEADER.map((name) => String(cells[name] ?? ''))

function toRows({ goal, metrics, stages, tasks }: Plan) {
  return [
    HEADER,
    line({ ID: 'goal', Тип: 'Мета', Назва: goal.title, Кінець: goal.date }),
    ...metrics.map((m) => line({ ID: m.id, Тип: 'Показник', Назва: m.title, Зараз: m.now, Ціль: m.goal })),
    ...stages.flatMap((s) => [
      line({ ID: s.id, Тип: 'Етап', Назва: s.title, Початок: s.from, Кінець: s.to, Нотатка: s.result }),
      ...tasks
        .filter((t) => t.s === s.id)
        .map((t) =>
          line({
            ...{ ID: t.id, Тип: 'Блок', Назва: t.title, Етап: t.s, Напрям: DIRECTIONS[t.dir], Хто: t.who },
            ...{ Кінець: t.date, Стан: STATES[t.st], Нотатка: t.note, X: t.x, Y: t.y },
          })
        ),
    ]),
  ]
}

const keyOf = (words: Record<string, string>, word: string) =>
  Object.keys(words).find((key) => words[key].toLowerCase() === word.toLowerCase())
/** A date typed by hand may be 5.01.2027. */
const dateOf = (text: string) => {
  const [, d, m, y] = /^(\d{1,2})\.(\d{1,2})\.(20\d\d)$/.exec(text) ?? []
  return y ? `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}` : text
}
const numberOf = (text: string) => (text === '' ? null : Number(text))

/** Nothing is guessed or dropped: a row that is not understood stops both reading and writing, so it cannot be lost. */
function toPlan(rows: string[][]): Plan {
  if (rows[0]?.some((name, i) => name.trim() !== (HEADER[i] ?? '')))
    throw new Unclear('Змінено назви або порядок стовпців.')
  const plan: { goal?: unknown; metrics: unknown[]; stages: unknown[]; tasks: unknown[] } = {
    ...{ metrics: [], stages: [], tasks: [] },
  }
  rows.slice(1).forEach((row, i) => {
    if (row.every((cell) => !cell.trim())) return
    const wrong = () => new Unclear(`Не вдалося прочитати рядок ${i + 2}.`)
    const c = Object.fromEntries(HEADER.map((name, at) => [name, (row[at] ?? '').trim()]))
    if (row.slice(HEADER.length).some((cell) => cell.trim())) throw wrong()
    const [schema, item, list] = {
      Мета: [goalSchema, { title: c.Назва, date: dateOf(c.Кінець) }, null] as const,
      Показник: [
        metricSchema,
        { id: c.ID, title: c.Назва, now: numberOf(c.Зараз), goal: numberOf(c.Ціль) },
        plan.metrics,
      ] as const,
      Етап: [
        stageSchema,
        { id: c.ID, title: c.Назва, from: dateOf(c.Початок), to: dateOf(c.Кінець), result: c.Нотатка },
        plan.stages,
      ] as const,
      Блок: [
        taskSchema,
        {
          ...{ id: c.ID, s: c.Етап, title: c.Назва, date: dateOf(c.Кінець), note: c.Нотатка, who: c.Хто },
          ...{ dir: keyOf(DIRECTIONS, c.Напрям), st: keyOf(STATES, c.Стан), x: numberOf(c.X), y: numberOf(c.Y) },
        },
        plan.tasks,
      ] as const,
    }[c.Тип] ?? [null, null, null]
    const parsed = schema?.safeParse(item)
    if (!parsed?.success || (!list && plan.goal)) throw wrong()
    if (list) list.push(parsed.data)
    else plan.goal = parsed.data
  })
  const parsed = planSchema.safeParse(plan)
  if (!parsed.success)
    throw new Unclear('Немає мети чи етапів, ID повторюється або блок посилається на невідомий етап.')
  return parsed.data
}

/** What is hidden is part of the revision: a plan opened under other rights cannot be saved, so it cannot drop blocks. */
const revisionOf = (rows: string[][], hidden: Direction[]) =>
  hidden.length ? digest([rows, [...hidden].sort()], 16) : digest(rows, 16)

const without = (plan: Plan, hidden: Direction[]): Plan => ({
  ...plan,
  tasks: plan.tasks.filter((task) => !hidden.includes(task.dir)),
})

export async function readTab(title: string, width: number) {
  const book = z
    .object({ sheets: z.array(z.object({ properties: z.object({ sheetId: z.number(), title: z.string() }) })) })
    .parse(await sheets('?fields=sheets.properties(sheetId,title)'))
  const tab = book.sheets.find(({ properties }) => properties.title === title)
  if (!tab) return null
  const { values } = z
    .object({ values: z.array(z.array(z.coerce.string())).default([]) })
    .parse(await sheets(`/values/${encodeURIComponent(title)}?valueRenderOption=FORMATTED_VALUE`))
  // Google leaves out empty cells at the end of a row.
  const rows = values.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill('')] as string[])
  return { sheetId: tab.properties.sheetId, rows }
}

function failure(error: unknown, action: string): Failure {
  if (error instanceof NotConnected) return { status: 503, reason: 'Таблицю ще не підключено.' }
  if (error instanceof Unclear)
    return { status: 422, reason: `${error.message} Виправте вкладку «План», у ній нічого не змінено.` }
  console.error(`marketing plan: ${action} failed:`, error instanceof Error ? error.message : 'unknown')
  return { status: 502, reason: 'Google Таблиця не відповідає.' }
}

/** `hidden` directions are left out before the plan leaves the server. */
export async function readPlan(hidden: Direction[] = []): Promise<PlanResult> {
  try {
    const tab = await readTab(TAB, HEADER.length)
    return tab
      ? { status: 200, plan: without(toPlan(tab.rows), hidden), revision: revisionOf(tab.rows, hidden) }
      : { status: 200, plan: null, revision: null }
  } catch (error) {
    return failure(error, 'read')
  }
}

let queue: Promise<unknown> = Promise.resolve()

/** Changes are saved one after another, each only over the plan the owner saw. */
export function savePlan(change: z.infer<typeof saveSchema>, hidden: Direction[] = []): Promise<PlanResult> {
  const result = queue.then(() => write(change, hidden))
  queue = result.catch(() => undefined)
  return result
}

async function write({ plan, revision }: z.infer<typeof saveSchema>, hidden: Direction[]): Promise<PlanResult> {
  try {
    const tab = await readTab(TAB, HEADER.length)
    const kept = tab ? toPlan(tab.rows).tasks.filter((task) => hidden.includes(task.dir)) : []
    if ((tab ? revisionOf(tab.rows, hidden) : null) !== revision)
      return { status: 409, reason: 'План у таблиці змінився. Показую новий, повторіть останню зміну.' }
    if (plan.tasks.some((task) => hidden.includes(task.dir)))
      return { status: 403, reason: 'Цей напрям вам недоступний.' }
    // Blocks that this person does not see stay as they are.
    const whole = planSchema.safeParse({ ...plan, tasks: [...plan.tasks, ...kept] })
    if (!whole.success)
      return { status: 422, reason: 'В етапі є блоки власника, тому видалити його не можна. Натисніть «Скасувати».' }
    const rows = toRows(whole.data)
    await writeTab(TAB, tab, rows, 1000)
    return { status: 200, plan: without(toPlan(rows), hidden), revision: revisionOf(rows, hidden) }
  } catch (error) {
    return failure(error, 'write')
  }
}

/** One request, so Google applies all of it or nothing. A missing tab is created. */
export async function writeTab(
  title: string,
  tab: { sheetId: number; rows: string[][] } | null,
  rows: string[][],
  rowCount: number
) {
  const sheetId = tab?.sheetId ?? randomInt(1, 2 ** 31 - 1)
  // Rows that are no longer needed are emptied by the same request.
  const empty = Array.from({ length: Math.max(0, (tab?.rows.length ?? 0) - rows.length) }, () => rows[0].map(() => ''))
  // Texts are stored as texts and never run as formulas.
  await sheets(':batchUpdate', {
    method: 'POST',
    body: JSON.stringify({
      requests: [
        ...(tab ? [] : newTab(sheetId, title, rowCount, rows[0].length)),
        {
          updateCells: {
            start: { sheetId, rowIndex: 0, columnIndex: 0 },
            rows: [...rows, ...empty].map((row) => ({
              values: row.map((text) => (text ? { userEnteredValue: { stringValue: text } } : {})),
            })),
            fields: 'userEnteredValue',
          },
        },
      ],
    }),
  })
}

const newTab = (sheetId: number, title: string, rowCount: number, columnCount: number) => [
  {
    addSheet: {
      properties: {
        ...{ sheetId, title },
        gridProperties: { rowCount, columnCount, frozenRowCount: 1 },
      },
    },
  },
  {
    repeatCell: {
      range: { sheetId },
      cell: { userEnteredFormat: { numberFormat: { type: 'TEXT' }, wrapStrategy: 'WRAP', verticalAlignment: 'TOP' } },
      fields: 'userEnteredFormat(numberFormat,wrapStrategy,verticalAlignment)',
    },
  },
  {
    repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: 1 },
      cell: { userEnteredFormat: { textFormat: { bold: true } } },
      fields: 'userEnteredFormat.textFormat.bold',
    },
  },
]
