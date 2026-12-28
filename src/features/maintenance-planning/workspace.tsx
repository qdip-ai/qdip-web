'use client'

import { useEffect, useState } from 'react'
import type { Locale } from '@/lib/observatory-i18n'
import {
  MAINTENANCE_SCENARIOS,
  maintenanceViewSchema,
  type MaintenancePlanView,
  type MaintenanceScenarioId,
  type MaintenanceView,
} from './contracts'
import { maintenancePlanningCopy, type MaintenancePlanningCopy } from './i18n'

type State = { kind: 'loading' | 'unavailable' | 'rateLimited' } | { kind: 'ready'; view: MaintenanceView }

const fill = (template: string, name: string, value: string | number) => template.replace(`{${name}}`, String(value))

async function load(scenario: MaintenanceScenarioId, signal: AbortSignal): Promise<State> {
  const response = await fetch(`/api/maintenance-planning?scenario=${scenario}`, { cache: 'no-store', signal })
  if (response.status === 429) return { kind: 'rateLimited' }
  if (!response.ok) return { kind: 'unavailable' }
  const view = maintenanceViewSchema.parse(await response.json())
  return view.scenario === scenario ? { kind: 'ready', view } : { kind: 'unavailable' }
}

export function MaintenancePlanningWorkspace({ locale }: { locale: Locale }) {
  const t = maintenancePlanningCopy(locale)
  const [request, setRequest] = useState<{ scenario: MaintenanceScenarioId; attempt: number }>({
    scenario: 'base',
    attempt: 0,
  })
  const [state, setState] = useState<State>({ kind: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    load(request.scenario, controller.signal)
      .catch((): State => ({ kind: 'unavailable' }))
      .then((next) => {
        if (!controller.signal.aborted) setState(next)
      })
    return () => controller.abort()
  }, [request])

  const start = (scenario: MaintenanceScenarioId) => {
    setState({ kind: 'loading' })
    setRequest((previous) => ({ scenario, attempt: previous.attempt + 1 }))
  }

  return (
    <main className="mx-auto w-full max-w-[1540px] px-4 py-8 text-white sm:px-5 md:px-8 lg:px-10">
      <header>
        <div className="observatory-eyebrow">{t.eyebrow}</div>
        <h1 className="mt-5 max-w-5xl text-3xl font-normal tracking-[-.025em] md:text-5xl">{t.title}</h1>
        <p className="mt-4 max-w-4xl text-base leading-7 text-slate-400">{t.subtitle}</p>
        <p className="mt-4 max-w-4xl border border-amber-300/20 p-4 text-sm leading-6 text-amber-200">{t.synthetic}</p>
      </header>

      <fieldset className="mt-8">
        <legend className="text-sm font-semibold text-slate-300">{t.scenarioLabel}</legend>
        <div className="mt-3 flex flex-wrap gap-3">
          {MAINTENANCE_SCENARIOS.map((id) => (
            <button
              key={id}
              type="button"
              aria-pressed={request.scenario === id}
              disabled={state.kind === 'loading'}
              onClick={() => start(id)}
              className={`rounded-lg border px-4 py-2.5 text-sm font-semibold disabled:opacity-60 ${
                request.scenario === id ? 'border-amber-300 text-amber-200' : 'border-white/10 text-slate-300'
              }`}
            >
              {t.scenarios[id]}
            </button>
          ))}
        </div>
      </fieldset>

      <div aria-live="polite" aria-busy={state.kind === 'loading'}>
        {state.kind === 'ready' ? (
          <Result t={t} view={state.view} />
        ) : (
          <div className="mt-8 border border-white/10 p-5 text-sm leading-6 text-slate-300">
            <p>{t[state.kind]}</p>
            {state.kind === 'loading' ? null : (
              <button
                type="button"
                onClick={() => start(request.scenario)}
                className="mt-4 rounded-lg border border-white/20 px-4 py-2 font-semibold"
              >
                {t.retry}
              </button>
            )}
          </div>
        )}
      </div>
    </main>
  )
}

function Result({ t, view }: { t: MaintenancePlanningCopy; view: MaintenanceView }) {
  return (
    <>
      <div className="mt-8 grid gap-5 lg:grid-cols-2">
        <Plan
          t={t}
          title={t.currentPlan}
          note={fill(t.currentRule, 'rule', t.rules[view.rule])}
          plan={view.current}
          testId="current-plan"
        />
        <Plan t={t} title={t.optimizedPlan} note={t.optimizedNote} plan={view.optimized} testId="optimized-plan" />
      </div>
      {view.current.downtimeCost === view.optimized.downtimeCost ? (
        <p className="mt-5 text-sm text-slate-300">{t.noDifference}</p>
      ) : null}
      <p className="mt-5 text-sm leading-6 text-slate-400">{t.slotNote}</p>

      <section className="mt-10">
        <h2 className="text-xl font-medium">{t.inputs}</h2>
        <Table
          head={[t.repair, t.skill, t.duration, t.deadline, t.costPerSlot, t.part]}
          rows={view.jobs.map((job) => [
            t.jobs[job.id],
            job.skills.map((skill) => t.skills[skill]).join(', '),
            job.durationSlots,
            job.deadlineSlot,
            job.downtimeCostPerSlot,
            job.needsScarcePart ? t.yes : t.no,
          ])}
        />
        <p className="mt-4 text-sm text-slate-300">{fill(t.stock, 'count', view.scarcePartQuantity)}</p>
      </section>

      <div className="mt-10 grid gap-8 lg:grid-cols-2">
        <section>
          <h2 className="text-xl font-medium">{t.team}</h2>
          <ul className="mt-4 space-y-2 text-sm text-slate-300">
            {view.technicians.map((technician) => (
              <li key={technician.id}>
                {t.technicians[technician.id]}: {technician.skills.map((skill) => t.skills[skill]).join(', ')};{' '}
                {fill(t.from, 'slot', technician.firstSlot)}
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="text-xl font-medium">{t.otherRules}</h2>
          <ul className="mt-4 space-y-2 text-sm text-slate-300">
            {view.ruleCosts.map((item) => (
              <li key={item.rule}>
                {t.rules[item.rule]}: {item.downtimeCost}
              </li>
            ))}
          </ul>
          <p className="mt-3 text-sm text-slate-400">{t.otherRulesNote}</p>
        </section>
      </div>
    </>
  )
}

function Plan({
  t,
  title,
  note,
  plan,
  testId,
}: {
  t: MaintenancePlanningCopy
  title: string
  note: string
  plan: MaintenancePlanView
  testId: string
}) {
  return (
    <section data-testid={testId} className="border border-white/10 p-5 md:p-6">
      <h2 className="text-xl font-medium">{title}</h2>
      <p className="mt-2 text-sm leading-6 text-slate-400">{note}</p>
      <p className="mt-5 text-sm text-slate-400">
        {t.downtimeCost}, {t.costUnit}
      </p>
      <p className="mt-1 text-3xl font-medium">{plan.downtimeCost}</p>
      <Table
        head={[t.repair, t.technician, t.start, t.finish]}
        rows={plan.assignments.map((item) => [
          t.jobs[item.jobId],
          t.technicians[item.technicianId],
          item.startSlot,
          item.finishSlot,
        ])}
      />
      {plan.unscheduled.length ? (
        <>
          <h3 className="mt-5 text-sm font-semibold text-slate-300">{t.unscheduled}</h3>
          <ul className="mt-2 space-y-1 text-sm leading-6 text-slate-400">
            {plan.unscheduled.map((item) => (
              <li key={item.jobId}>
                {t.jobs[item.jobId]}: {t.reasons[item.reason]}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  )
}

function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="mt-4 overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-slate-400">
          <tr>
            {head.map((label) => (
              <th key={label} scope="col" className="border-b border-white/10 py-2 pr-4 font-medium">
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={String(row[0])}>
              {row.map((cell, index) => (
                <td key={head[index]} className="border-b border-white/5 py-2 pr-4 text-slate-300">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
