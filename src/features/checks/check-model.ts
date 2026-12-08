import { z } from 'zod'
import { currencies, type CurrencyCode } from '../../lib/currencies'
import { decimalAmountSchema, formatMoney, toMinorUnits } from '../payments/payment-model'

export const checkDirections = ['issued', 'received'] as const
export const checkStatuses = [
  'preparing', 'issued', 'paid', 'returned', 'cancelled',
  'portfolio', 'deposited', 'collected', 'endorsed', 'dishonored',
] as const

const directionSchema = z.enum(checkDirections)
const statusSchema = z.enum(checkStatuses)
const dateSchema = z.iso.date('Geçerli bir tarih girin.')
const optionalDateSchema = z.union([z.literal(''), dateSchema])
const positiveAmountSchema = decimalAmountSchema.refine(
  (value) => BigInt(value.replace('.', '')) > 0n,
  'Tutar sıfırdan büyük olmalı.',
)

const checkFields = z.object({
  organizationId: z.uuid('Şirket seçin.'),
  direction: directionSchema,
  counterparty: z.string().trim().min(1, 'Firma/kişi adını girin.').max(200, 'En fazla 200 karakter girin.'),
  checkNumber: z.string().trim().min(1, 'Çek numarasını girin.').max(100, 'En fazla 100 karakter girin.'),
  bankName: z.string().trim().max(100, 'En fazla 100 karakter girin.'),
  amount: positiveAmountSchema,
  currency: z.enum(['TRY', 'EUR', 'USD']),
  checkDate: dateSchema,
  handoverOn: optionalDateSchema,
  dueOn: dateSchema,
  completedOn: optionalDateSchema,
  status: statusSchema,
  notes: z.string().trim().max(2000, 'En fazla 2000 karakter girin.'),
})

function validateStatusAndCompletion(
  check: { direction: 'issued' | 'received'; status: (typeof checkStatuses)[number]; completedOn: string },
  context: z.RefinementCtx,
) {
  const allowed = check.direction === 'issued'
    ? ['preparing', 'issued', 'paid', 'returned', 'cancelled']
    : ['portfolio', 'deposited', 'collected', 'endorsed', 'dishonored', 'returned']
  if (!allowed.includes(check.status)) {
    context.addIssue({ code: 'custom', path: ['status'], message: 'Bu çek yönü için uygun bir durum seçin.' })
  }
  const completed = check.status === 'paid' || check.status === 'collected'
  if (completed && !check.completedOn) {
    context.addIssue({ code: 'custom', path: ['completedOn'], message: 'Tamamlanan çek için gerçekleşme tarihini girin.' })
  } else if (!completed && check.completedOn) {
    context.addIssue({ code: 'custom', path: ['completedOn'], message: 'Bu durumda gerçekleşme tarihi boş olmalı.' })
  }
}

export const checkInputSchema = checkFields.superRefine(validateStatusAndCompletion)
export const checkRecordSchema = checkFields.safeExtend({
  id: z.uuid(),
  createdBy: z.uuid().nullable(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  revision: z.number().int().positive(),
}).superRefine(validateStatusAndCompletion)

export type CheckInput = z.infer<typeof checkInputSchema>
export type CheckRecord = z.infer<typeof checkRecordSchema>
export type CheckDirection = (typeof checkDirections)[number]
export type CheckStatus = (typeof checkStatuses)[number]

const closedStatuses = new Set<CheckStatus>(['paid', 'returned', 'cancelled', 'collected', 'endorsed', 'dishonored'])

function addDays(date: string, days: number): string {
  const base = new Date(`${date}T00:00:00Z`)
  base.setUTCDate(base.getUTCDate() + days)
  return base.toISOString().slice(0, 10)
}

export function summarizeChecks(checks: readonly CheckRecord[], today: string, horizonDays = 30) {
  const openChecks = checks.filter((check) => !closedStatuses.has(check.status))
  const horizon = addDays(today, horizonDays)
  return {
    openCount: openChecks.length,
    overdueCount: openChecks.filter((check) => check.dueOn < today).length,
    upcomingCount: openChecks.filter((check) => check.dueOn >= today && check.dueOn <= horizon).length,
    currencies: currencies.map(({ code, label }) => {
      const records = openChecks.filter((check) => check.currency === code)
      return {
        code,
        label,
        count: records.length,
        amount: records.reduce((sum, check) => sum + toMinorUnits(check.amount), 0n),
      }
    }),
  }
}

export function filterChecks(
  checks: readonly CheckRecord[],
  filters: { query: string; direction: string; status: string; currency: string; year: string; month: string },
) {
  const query = filters.query.trim().toLocaleLowerCase('tr-TR')
  return checks.filter((check) =>
    (!filters.direction || check.direction === filters.direction) &&
    (!filters.status || check.status === filters.status) &&
    (!filters.currency || check.currency === filters.currency) &&
    (!filters.year || check.dueOn.startsWith(`${filters.year}-`)) &&
    (!filters.month || check.dueOn.slice(5, 7) === filters.month) &&
    (!query || `${check.counterparty} ${check.checkNumber} ${check.bankName} ${check.notes}`.toLocaleLowerCase('tr-TR').includes(query)),
  )
}

export function formatCheckAmount(amount: string, currency: CurrencyCode) {
  return formatMoney(toMinorUnits(amount), currency)
}
