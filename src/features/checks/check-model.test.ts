import { describe, expect, it } from 'vitest'
import { checkInputSchema, filterChecks, summarizeChecks, type CheckRecord } from './check-model'

const organizationId = '00000000-0000-4000-8000-000000000011'

function record(overrides: Partial<CheckRecord> = {}): CheckRecord {
  return {
    id: '00000000-0000-4000-8000-000000000031',
    organizationId,
    direction: 'issued',
    counterparty: 'Supplier',
    checkNumber: 'CHK-100',
    bankName: 'Bank A',
    amount: '100.00',
    currency: 'TRY',
    checkDate: '2026-11-20',
    handoverOn: '',
    dueOn: '2026-12-10',
    completedOn: '',
    status: 'issued',
    notes: '',
    createdBy: null,
    createdAt: '2026-11-20T12:00:00.000Z',
    updatedAt: '2026-11-20T12:00:00.000Z',
    revision: 1,
    ...overrides,
  }
}

describe('checkInputSchema', () => {
  const valid = {
    organizationId,
    direction: 'issued',
    counterparty: 'Supplier',
    checkNumber: 'CHK-100',
    bankName: '',
    amount: '1250,50',
    currency: 'TRY',
    checkDate: '2026-11-20',
    handoverOn: '',
    dueOn: '2026-12-20',
    completedOn: '',
    status: 'preparing',
    notes: '',
  }

  it('normalizes exact decimal input and rejects invalid direction-specific completion', () => {
    expect(checkInputSchema.parse(valid).amount).toBe('1250.50')
    expect(checkInputSchema.safeParse({ ...valid, direction: 'issued', status: 'collected' }).success).toBe(false)
    expect(checkInputSchema.safeParse({ ...valid, status: 'paid' }).success).toBe(false)
    expect(checkInputSchema.safeParse({ ...valid, status: 'paid', completedOn: '2026-12-20' }).success).toBe(true)
    expect(checkInputSchema.safeParse({ ...valid, amount: '0' }).success).toBe(false)
    expect(checkInputSchema.safeParse({ ...valid, amount: '1000000000000' }).success).toBe(false)
    expect(checkInputSchema.safeParse({ ...valid, currency: 'EUR' }).success).toBe(false)
    expect(checkInputSchema.safeParse({ ...valid, currency: 'USD' }).success).toBe(false)
  })

  it('requires completion dates only for successful settlement statuses', () => {
    const received = { ...valid, direction: 'received', status: 'collected', completedOn: '2026-12-20' }
    expect(checkInputSchema.safeParse(received).success).toBe(true)
    expect(checkInputSchema.safeParse({ ...received, completedOn: '' }).success).toBe(false)
    expect(checkInputSchema.safeParse({ ...valid, completedOn: '2026-12-20' }).success).toBe(false)
  })
})

describe('check summaries and filters', () => {
  it('summarizes all open cheques as exact TL amounts', () => {
    const summary = summarizeChecks([
      record(),
      record({ id: '00000000-0000-4000-8000-000000000032', direction: 'received', status: 'portfolio', amount: '50.25', dueOn: '2026-12-30' }),
      record({ id: '00000000-0000-4000-8000-000000000033', status: 'paid', completedOn: '2026-12-10' }),
    ], '2026-12-10')

    expect(summary.openCount).toBe(2)
    expect(summary.overdueCount).toBe(0)
    expect(summary.upcomingCount).toBe(2)
    expect(summary.openAmount.toString()).toBe('15025')
  })

  it('filters by direction, due period, status, and searchable counterparty/check number/bank', () => {
    const checks = [record(), record({
      id: '00000000-0000-4000-8000-000000000032',
      direction: 'received',
      counterparty: 'Müşteri',
      checkNumber: 'CHK-200',
      bankName: 'Bank B',
      status: 'portfolio',
    })]

    expect(filterChecks(checks, { query: 'bank b', direction: 'received', status: 'portfolio', year: '2026', month: '12' })).toHaveLength(1)
  })
})
