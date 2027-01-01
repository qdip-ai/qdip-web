import assert from 'node:assert/strict'
import test from 'node:test'

import { findObservatoryApplicationByRoute, observableApplications, observatoryApplicationHref } from './applications'
import { MODEL_DOCTOR_ENABLED } from './model-doctor-availability'

test('Observatory discovery exposes system applications and domain use cases from one registry', () => {
  assert.deepEqual(
    observableApplications().map(({ id, route }) => [id, route]),
    [
      ['decision-challenge', '/challenges'],
      ...(MODEL_DOCTOR_ENABLED ? [['model-doctor', '/model-doctor']] : []),
      ['readiness-recovery', '/readiness-recovery'],
      ['resource-allocation', '/resource-allocation'],
      ['supply-network-optimization', '/supply-network-optimization'],
      ['contractor-allocation', '/contractor-allocation'],
      ['gtm-lab', '/gtm-lab'],
    ]
  )
})

test('route lookup resolves application subroutes', () => {
  assert.equal(findObservatoryApplicationByRoute('/decision-intake'), undefined)
  assert.equal(findObservatoryApplicationByRoute('/challenges')?.id, 'decision-challenge')
  assert.equal(
    findObservatoryApplicationByRoute('/model-doctor')?.id,
    MODEL_DOCTOR_ENABLED ? 'model-doctor' : undefined
  )
  assert.equal(findObservatoryApplicationByRoute('/contractor-allocation/replay')?.id, 'contractor-allocation')
  assert.equal(findObservatoryApplicationByRoute('/readiness-recovery'), undefined)
})

test('direct RR links use the selected language without making RR a hosted Observatory route', () => {
  const rr = observableApplications().find(({ id }) => id === 'readiness-recovery')!
  for (const locale of ['en', 'uk', 'pl'] as const) {
    assert.equal(observatoryApplicationHref(rr, locale), `https://rr.qdip.ai/${locale}`)
  }
  const challenge = observableApplications().find(({ id }) => id === 'decision-challenge')!
  assert.equal(observatoryApplicationHref(challenge, 'uk'), '/uk/challenges')
  assert.equal(findObservatoryApplicationByRoute('/maintenance-planning'), undefined)
})
