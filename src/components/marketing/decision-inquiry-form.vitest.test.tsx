import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { trackMetaLead } from '@/lib/qdip-meta-pixel'
import { DecisionInquiryForm } from './decision-inquiry-form'

vi.mock('@/lib/qdip-meta-pixel', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/qdip-meta-pixel')>()),
  trackMetaLead: vi.fn(),
}))

const id = '76b9ff74-e71c-49cc-a960-69f8e98f9075'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

function submit(body: object, consent: boolean, variant: 'decision' | 'serviceops' = 'decision', ok = true) {
  const request = vi.fn().mockResolvedValue({ ok, json: async () => body })
  vi.stubGlobal('fetch', request)
  const { container } = render(<DecisionInquiryForm locale="en" variant={variant} />)
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Ada' } })
  fireEvent.change(screen.getByLabelText('Organization'), { target: { value: 'Example Org' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@example.org' } })
  const decision = container.querySelector('textarea[name="decision"]')
  if (!decision) throw new Error('Decision field missing')
  fireEvent.change(decision, { target: { value: 'Choose which projects get capacity.' } })
  if (consent) fireEvent.click(screen.getByRole('checkbox'))
  fireEvent.click(screen.getByRole('button', { name: /describe your decision|request a serviceops pilot/i }))
  return request
}

describe('Decision inquiry Meta measurement', () => {
  it('only emits a confirmed consented conversion after the form is removed', async () => {
    const request = submit({ ok: true, id, conversionEligible: true }, true)
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
    await waitFor(() => expect(trackMetaLead).toHaveBeenCalledExactlyOnceWith(id))
    const body = JSON.parse(request.mock.calls[0][1].body)
    expect(body).not.toHaveProperty('metaMeasurement')
  })

  it('submits normally without advertising consent', async () => {
    submit({ ok: true, id, conversionEligible: true }, false)
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(trackMetaLead).not.toHaveBeenCalled()
  })

  it('does not count duplicate submissions or incomplete receipts', async () => {
    submit({ ok: true, id, conversionEligible: false }, true)
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(trackMetaLead).not.toHaveBeenCalled()
  })

  it('does not count a failed delivery', async () => {
    submit({ error: 'delivery_failed' }, true, 'decision', false)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(trackMetaLead).not.toHaveBeenCalled()
  })

  it('leaves ServiceOps inquiries untouched', async () => {
    submit({ ok: true, id, conversionEligible: true }, false, 'serviceops')
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
    expect(await screen.findByRole('status')).toBeInTheDocument()
    expect(trackMetaLead).not.toHaveBeenCalled()
  })
})
