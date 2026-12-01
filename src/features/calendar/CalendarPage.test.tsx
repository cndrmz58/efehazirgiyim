import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaymentContext, type PaymentStore } from '../payments/payment-store'
import type { Payment } from '../payments/payment-model'
import { CalendarPage } from './CalendarPage'

const payment: Payment = {
  id: '00000000-0000-4000-8000-000000000001',
  organizationId: '00000000-0000-4000-8000-000000000011',
  detail: 'Kira', type: 'rent', paymentMethod: 'bank', amount: '100.00', remainingAmount: '100.00',
  currency: 'TRY', dueOn: '2028-02-29', paidOn: '', notes: '', status: 'unpaid',
  createdBy: null, createdAt: '2028-01-01T00:00:00Z', updatedAt: '2028-01-01T00:00:00Z', revision: 1,
}

function renderCalendar(overrides: Partial<PaymentStore> = {}) {
  const store: PaymentStore = {
    status: 'ready', payments: [], organizations: [{ id: payment.organizationId, name: 'Şirket', canEdit: false }],
    creatorLabels: [], historicalCreatorLabels: [], canEdit: false, busy: false, error: null, feedback: '',
    reload: vi.fn(), savePayment: vi.fn(), deletePayment: vi.fn(), ...overrides,
  }
  render(<MemoryRouter><PaymentContext.Provider value={store}><CalendarPage /></PaymentContext.Provider></MemoryRouter>)
}

afterEach(() => {
  vi.useRealTimers()
})

describe('Ödeme takvimi', () => {
  it('artık yıl gününü, yalnız açık ve vadeli kayıtları ve taşan kayıt sayısını gösterir', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2028, 1, 1))
    renderCalendar({ payments: [
      payment,
      { ...payment, id: '2', detail: 'Elektrik', status: 'partially_paid', remainingAmount: '40.00', currency: 'EUR' },
      { ...payment, id: '3', detail: 'Su' },
      { ...payment, id: '4', detail: 'Ödenmiş', status: 'paid', remainingAmount: '0.00', paidOn: '2028-02-01' },
      { ...payment, id: '5', detail: 'Vadesiz', dueOn: '' },
    ] })
    const day = screen.getByRole('button', { name: '29 Şubat 2028: 3 açık ödeme' })
    expect(day).toHaveTextContent('+1 diğer')
    fireEvent.click(day)
    const dialog = screen.getByRole('dialog', { name: '29 Şubat 2028' })
    expect(within(dialog).getByText('40,00 EUR')).toBeVisible()
    expect(within(dialog).queryByText('Ödenmiş')).not.toBeInTheDocument()
    expect(within(dialog).getAllByRole('link', { name: 'Ödemeye git' })).toHaveLength(3)
    fireEvent.click(within(dialog).getByRole('button', { name: 'Detayı kapat' }))
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki ay' }))
    expect(screen.getByRole('table', { name: 'Mart 2028 ödeme takvimi' })).toBeVisible()
    expect(screen.queryByRole('button', { name: /açık ödeme/ })).not.toBeInTheDocument()
  })

  it('yükleme hatasında eski veya eksik ödemeleri göstermez', () => {
    renderCalendar({ status: 'error', payments: [payment], error: 'Bağlantı hatası' })
    expect(screen.getByRole('alert')).toHaveTextContent('Bağlantı hatası')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Yeniden dene' })).toBeVisible()
  })
})
