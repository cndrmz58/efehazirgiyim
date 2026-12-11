import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import { PaymentContext, type PaymentStore } from '../payments/payment-store'
import { paymentSchema } from '../payments/payment-model'
import { localIsoDate } from '../payments/payment-model'
import { OverviewPage } from './OverviewPage'

const organizationId = '00000000-0000-4000-8000-000000000011'

function payment(id: string, detail: string, dueOn: string) {
  return paymentSchema.parse({
    id,
    organizationId,
    detail,
    type: 'invoice',
    paymentMethod: 'bank',
    amount: '100.00',
    remainingAmount: '100.00',
    currency: 'TRY',
    dueOn,
    paidOn: '',
    notes: '',
    status: 'unpaid',
    createdAt: '2026-11-18T12:00:00Z',
    createdBy: null,
    updatedAt: '2026-11-18T12:00:00Z',
    revision: 1,
  })
}

describe('genel bakış vade listeleri', () => {
  it('gecikmiş ve yaklaşan kayıtları şirket, vade ve kalan tutarla özetin üstünde gösterir', () => {
    const store: PaymentStore = {
      status: 'ready',
      payments: [
        payment('00000000-0000-4000-8000-000000000031', 'Gecikmiş fatura', '2000-01-01'),
        payment('00000000-0000-4000-8000-000000000032', 'Bugünkü fatura', localIsoDate()),
      ],
      organizations: [{ id: organizationId, name: 'EFE Tekstil', canEdit: false }],
      creatorLabels: [],
      historicalCreatorLabels: [],
      canEdit: false,
      busy: false,
      error: null,
      feedback: '',
      reload: () => undefined,
      savePayment: async () => false,
      deletePayment: async () => false,
    }

    render(
      <MemoryRouter>
        <PaymentContext.Provider value={store}><OverviewPage /></PaymentContext.Provider>
      </MemoryRouter>,
    )

    const overdueList = screen.getByRole('list', { name: 'Gecikmiş ödemeler listesi' })
    const upcomingList = screen.getByRole('list', { name: 'Yaklaşan vadeler · 30 gün listesi' })
    expect(within(overdueList).getByText('Gecikmiş fatura')).toBeVisible()
    expect(within(upcomingList).getByText('Bugünkü fatura')).toBeVisible()
    expect(within(upcomingList).getByText('EFE Tekstil')).toBeVisible()
    expect(within(upcomingList).getByText('100,00 TL')).toBeVisible()

    const dueHeading = screen.getByRole('heading', { name: 'Gecikmiş ödemeler' })
    const trendHeading = screen.getByRole('heading', { name: 'Ödenen tutar eğilimi' })
    expect(dueHeading.compareDocumentPosition(trendHeading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

describe('ödenen tutar eğilimi', () => {
  it('ayları yıllara göre ayırır ve filtrelenen toplamı boş sonuçlar dahil günceller', async () => {
    const user = userEvent.setup()
    const paid = (id: string, paidOn: string, overrides: Record<string, unknown> = {}) => paymentSchema.parse({
      ...payment(id, 'Ödeme', '2026-01-01'),
      status: 'paid', remainingAmount: '0.00', paidOn, ...overrides,
    })
    const otherOrganization = '00000000-0000-4000-8000-000000000022'
    const store: PaymentStore = {
      status: 'ready',
      payments: [
        paid('00000000-0000-4000-8000-000000000031', '2025-01-10'),
        paid('00000000-0000-4000-8000-000000000032', '2026-01-10', { type: 'tax', organizationId: otherOrganization }),
        paid('00000000-0000-4000-8000-000000000033', '2026-02-10', { status: 'partially_paid', remainingAmount: '40.00' }),
      ],
      organizations: [{ id: organizationId, name: 'EFE', canEdit: false }, { id: otherOrganization, name: 'Diğer', canEdit: false }],
      creatorLabels: [], historicalCreatorLabels: [], canEdit: false, busy: false, error: null, feedback: '',
      reload: () => undefined, savePayment: async () => false, deletePayment: async () => false,
    }

    render(<MemoryRouter><PaymentContext.Provider value={store}><OverviewPage /></PaymentContext.Provider></MemoryRouter>)
    const chart = screen.getByRole('region', { name: 'Ödenen tutar eğilimi' })
    const total = within(chart).getByText('Filtrelenen dönem toplamı').parentElement!
    expect(within(total).getByText('260,00 TL')).toBeVisible()
    expect(within(chart).getByRole('listitem', { name: 'Ocak 2025: 100,00 TL' })).toBeInTheDocument()
    expect(within(chart).getByRole('listitem', { name: 'Şubat 2026: 60,00 TL' })).toBeInTheDocument()
    await user.click(within(chart).getByText('Aylık tutarları göster'))
    expect(within(chart).getByText('Şubat 2026')).toBeVisible()

    await user.selectOptions(within(chart).getByLabelText('Gerçekleşen ödeme yılı'), '2026')
    expect(within(total).getByText('160,00 TL')).toBeVisible()
    await user.selectOptions(within(chart).getByLabelText('Ay filtresi'), '01')
    expect(within(total).getByText('100,00 TL')).toBeVisible()
    await user.selectOptions(within(chart).getByLabelText('Ödeme türü'), 'invoice')
    expect(within(total).getByText('0,00 TL')).toBeVisible()
    expect(within(chart).getByText('Seçilen para birimi ve dönemde gerçekleşen ödeme yok.')).toBeVisible()
    await user.selectOptions(within(chart).getByLabelText('Ödeme türü'), '')
    await user.selectOptions(within(chart).getByLabelText('Şirket'), organizationId)
    expect(within(total).getByText('0,00 TL')).toBeVisible()
    await user.selectOptions(within(chart).getByLabelText('Şirket'), otherOrganization)
    expect(within(total).getByText('100,00 TL')).toBeVisible()
    await user.selectOptions(within(chart).getByLabelText('Para birimi'), 'EUR')
    expect(within(total).getByText('0,00 EUR')).toBeVisible()
  })
})
