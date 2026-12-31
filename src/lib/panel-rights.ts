import 'server-only'

import { z } from 'zod'
import { type Direction, DIRECTIONS, readTab, writeTab } from '@/lib/marketing-plan'
import type { PanelPerson } from '@/lib/owner-access'

/**
 * What a person with the qdip_smm role sees in the panel at gez.qdip.ai/panel. The owner sets it there; it is kept in
 * its own tab of the publishing sheet. Without the tab the owner's personal part is hidden.
 */
const TAB = 'Доступ'
const HEADER = ['ID', 'Що', 'Менеджер бачить']
const NAMES = { ...DIRECTIONS, posts: 'Особисті дописи' } as const
const KEYS = ['so', 'qd', 'di', 'posts'] as const

export const rightsSchema = z.object({ so: z.boolean(), qd: z.boolean(), di: z.boolean(), posts: z.boolean() }).strict()
export type Rights = z.infer<typeof rightsSchema>
const START: Rights = { so: true, qd: true, di: false, posts: false }

/** Once the tab exists, only a clear «Так» opens something: a missing or misspelt row keeps it hidden. */
export async function readRights(): Promise<Rights> {
  const tab = await readTab(TAB, HEADER.length)
  if (!tab) return START
  const shown = (key: string) => {
    const rows = tab.rows.filter((row) => row[0].trim() === key)
    return rows.length === 1 && rows[0][2].trim().toLowerCase() === 'так'
  }
  return { so: shown('so'), qd: shown('qd'), di: shown('di'), posts: shown('posts') }
}

export async function saveRights(rights: Rights): Promise<Rights> {
  const rows = [HEADER, ...KEYS.map((key) => [key, NAMES[key], rights[key] ? 'Так' : 'Ні'])]
  await writeTab(TAB, await readTab(TAB, HEADER.length), rows, 20)
  return rights
}

/** Nothing is hidden from the owner, and the owner's work does not depend on this tab. */
export async function hiddenFrom(person: PanelPerson): Promise<{ directions: Direction[]; posts: boolean }> {
  if (person.owner) return { directions: [], posts: false }
  const rights = await readRights()
  return { directions: (['so', 'qd', 'di'] as const).filter((key) => !rights[key]), posts: !rights.posts }
}

/** Posts of the owner's personal brand are named DI-… in the sheet. */
export const isPersonal = (id: string) => /^DI-/i.test(id)
