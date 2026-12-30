'use client'

import { useState, type KeyboardEvent, type PointerEvent } from 'react'
import styles from './statistics.module.css'

type Point = { label: string; count: number; text: string; y: number }

/** Coordinates are percentages of the plot. The table under the chart holds the same numbers. */
export function VisitsChart({ points, line, area }: { points: Point[]; line: string; area: string }) {
  const last = points.length - 1
  const [active, setActive] = useState<number | null>(null)
  const shown = active ?? last
  const x = (shown / last) * 100
  const point = points[shown]

  const follow = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    setActive(Math.max(0, Math.min(last, Math.round(((event.clientX - box.left) / box.width) * last))))
  }
  const step = (event: KeyboardEvent) => {
    const to = { ArrowLeft: shown - 1, ArrowRight: shown + 1, Home: 0, End: last }[event.key]
    if (to === undefined) return
    event.preventDefault()
    setActive(Math.max(0, Math.min(last, to)))
  }

  return (
    <div
      className={styles.plot}
      role="slider"
      tabIndex={0}
      aria-label="Відвідування за днями"
      aria-valuemin={0}
      aria-valuemax={last}
      aria-valuenow={shown}
      aria-valuetext={`${point.label}: ${point.text}`}
      onPointerMove={follow}
      onPointerDown={follow}
      onPointerLeave={() => setActive(null)}
      onBlur={() => setActive(null)}
      onKeyDown={step}
    >
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
        <path d={area} className={styles.area} />
        <path d={line} className={styles.line} pathLength={1} />
      </svg>
      {active === null ? null : <span className={styles.crosshair} style={{ left: `${x}%` }} />}
      <span className={styles.dot} style={{ left: `${x}%`, top: `${point.y}%` }} />
      {active === null ? null : (
        <span className={styles.tooltip} style={{ left: `${x}%`, translate: `${-x}% 0` }}>
          <b>{point.text}</b>
          {point.label}
        </span>
      )}
    </div>
  )
}
