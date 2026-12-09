import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PaymentContext, type PaymentStore } from '../payments/payment-store'
import { localIsoDate, type Payment } from '../payments/payment-model'
import type { CheckRecord } from '../checks/check-model'
import * as checkRepository from '../checks/check-repository'
import { CalendarPage } from './CalendarPage'

const payment: Payment = {
  id: '00000000-0000-4000-8000-000000000001',
  organizationId: '00000000-0000-4000-8000-000000000011',
  detail: 'Kira', type: 'rent', paymentMethod: 'bank', amount: '100.00', remainingAmount: '100.00',
  currency: 'TRY', dueOn: '2028-02-29', paidOn: '', notes: '', status: 'unpaid',
  createdBy: null, createdAt: '2028-01-01T00:00:00Z', updatedAt: '2028-01-01T00:00:00Z', revision: 1,
}

function renderCalendar(overrides: Partial<PaymentStore> = {}, client: SupabaseClient | null = null) {
  const store: PaymentStore = {
    status: 'ready', payments: [], organizations: [{ id: payment.organizationId, name: 'Şirket', canEdit: false }],
    creatorLabels: [], historicalCreatorLabels: [], canEdit: false, busy: false, error: null, feedback: '',
    reload: vi.fn(), savePayment: vi.fn(), deletePayment: vi.fn(), ...overrides,
  }
  return render(<MemoryRouter><PaymentContext.Provider value={store}><CalendarPage client={client} /></PaymentContext.Provider></MemoryRouter>)
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('Ödeme takvimi', () => {
  const client = () => createClient('https://calendar-test.supabase.co', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })

  it('geçerli ayda açılır, kayıtsız bugünü işaretler ve yeniden açıldığında geçerli aya döner', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2028, 1, 1, 12))
    const calendar = renderCalendar()
    expect(screen.getByRole('heading', { name: 'Şubat 2028' })).toBeVisible()
    const today = screen.getByText('Bugün').closest('time')
    expect(today).toHaveAttribute('datetime', '2028-02-01')
    expect(today).toHaveAttribute('aria-current', 'date')
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki ay' }))
    expect(screen.queryByText('Bugün')).not.toBeInTheDocument()
    calendar.unmount()
    renderCalendar()
    expect(screen.getByRole('heading', { name: 'Şubat 2028' })).toBeVisible()
    expect(screen.getByText('Bugün')).toBeVisible()
  })

  it('bugünkü ödeme tıklanabilir kalır ve gece yarısı bugünün işareti güncellenir', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date(2028, 1, 29, 23, 59, 59))
    renderCalendar({ payments: [payment] })
    const day = screen.getByRole('button', { name: '29 Şubat 2028: 1 açık ödeme' })
    expect(day).toHaveAttribute('aria-current', 'date')
    expect(within(day).getByText('Bugün')).toBeVisible()
    fireEvent.click(day)
    expect(screen.getByRole('dialog')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Detayı kapat' }))
    act(() => { vi.advanceTimersByTime(1100) })
    expect(screen.queryByText('Bugün')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki ay' }))
    const today = screen.getByText('Bugün').closest('time')
    expect(today).toHaveAttribute('datetime', '2028-03-01')
    expect(today).toHaveAttribute('aria-current', 'date')
  })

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

  it('ödeme yetkisi olmasa da tüm çekleri vade gününde yönü, durumu ve tutarıyla gösterir', async () => {
    const dueOn = `${localIsoDate().slice(0, 7)}-15`
    const check: CheckRecord = {
      id: payment.id, organizationId: payment.organizationId, direction: 'issued',
      counterparty: 'Tedarikçi', checkNumber: 'CHK-1', bankName: '', amount: '100.00', currency: 'TRY',
      checkDate: dueOn, handoverOn: '', dueOn, completedOn: '', status: 'cancelled', notes: '',
      createdBy: null, createdAt: '2028-01-01T00:00:00Z', updatedAt: '2028-01-01T00:00:00Z', revision: 1,
    }
    vi.spyOn(checkRepository, 'loadChecks').mockResolvedValue({
      ok: true, value: {
        userId: payment.id,
        organizations: [{ id: payment.organizationId, name: 'Şirket', canEdit: false, canDelete: false }],
        checks: [check, { ...check, id: '2', direction: 'received', counterparty: 'Müşteri', checkNumber: 'CHK-2', status: 'collected', completedOn: dueOn }],
      },
    })
    renderCalendar({ organizations: [], payments: [] }, client())
    const day = await screen.findByRole('button', { name: /15 .*: 2 çek/ })
    fireEvent.click(day)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByText('Verilen çek · Tedarikçi')).toBeVisible()
    expect(within(dialog).getByText('Alınan çek · Müşteri')).toBeVisible()
    expect(within(dialog).getByText('İptal')).toBeVisible()
    expect(within(dialog).getByText('Tahsil edildi')).toBeVisible()
    expect(within(dialog).getAllByText('100,00 TL')).toHaveLength(2)
    expect(within(dialog).getAllByRole('link', { name: 'Çek yönetimine git' })[0]).toHaveAttribute('href', '/checks')
  })

  it('çek yükleme hatasını gösterir, ödemeleri korur ve yeniden denemede çekleri yükler', async () => {
    const dueOn = `${localIsoDate().slice(0, 7)}-15`
    const load = vi.spyOn(checkRepository, 'loadChecks')
      .mockResolvedValueOnce({ ok: false, reason: 'incomplete' })
      .mockResolvedValue({ ok: true, value: { userId: payment.id, organizations: [], checks: [] } })
    const reload = vi.fn()
    renderCalendar({ payments: [{ ...payment, dueOn }], reload }, client())
    expect(await screen.findByRole('alert')).toHaveTextContent('Çekler takvimde gösterilemiyor')
    expect(screen.getByRole('button', { name: /1 açık ödeme/ })).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Yenile' }))
    expect(await screen.findByText('Aktif şirket üyeliğiniz yok. Yöneticinize başvurun.')).toBeVisible()
    expect(reload).toHaveBeenCalledOnce()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('çıkış yapıldıktan sonra tamamlanan eski çek isteğini göstermez', async () => {
    const supabase = client()
    let notify: Parameters<typeof supabase.auth.onAuthStateChange>[0] | undefined
    vi.spyOn(supabase.auth, 'onAuthStateChange').mockImplementation((callback) => {
      notify = callback
      return { data: { subscription: { id: 'test', callback, unsubscribe: vi.fn() } } }
    })
    let resolveLoad: ((result: Awaited<ReturnType<typeof checkRepository.loadChecks>>) => void) | undefined
    vi.spyOn(checkRepository, 'loadChecks').mockImplementation(() => new Promise((resolve) => { resolveLoad = resolve }))
    renderCalendar({}, supabase)
    expect(notify).toBeDefined()
    expect(resolveLoad).toBeDefined()
    await act(async () => { await notify?.('SIGNED_OUT', null) })
    await act(async () => {
      resolveLoad?.({
        ok: true, value: {
          userId: payment.id,
          organizations: [{ id: payment.organizationId, name: 'Şirket', canEdit: false, canDelete: false }],
          checks: [{
            id: payment.id, organizationId: payment.organizationId, direction: 'issued',
            counterparty: 'Eski çek', checkNumber: 'CHK-1', bankName: '', amount: '100.00', currency: 'TRY',
            checkDate: localIsoDate(), handoverOn: '', dueOn: localIsoDate(), completedOn: '', status: 'issued', notes: '',
            createdBy: null, createdAt: '2028-01-01T00:00:00Z', updatedAt: '2028-01-01T00:00:00Z', revision: 1,
          }],
        },
      })
    })
    expect(screen.queryByText(/Eski çek/)).not.toBeInTheDocument()
    expect(screen.getByRole('status')).toHaveTextContent('Çek kayıtları yükleniyor')
  })
})
