import { createClient } from '@supabase/supabase-js'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ChecksWorkspace } from './ChecksWorkspace'

const userId = '00000000-0000-4000-8000-000000000001'
const organizationId = '00000000-0000-4000-8000-000000000011'
let clientCounter = 0
const row = {
  id: '00000000-0000-4000-8000-000000000031',
  organization_id: organizationId,
  direction: 'issued',
  counterparty: 'Tedarikçi',
  check_number: 'CHK-100',
  bank_name: 'Banka A',
  amount: '100.1',
  currency: 'TRY',
  check_date: '2026-11-20',
  handover_on: '2026-11-22',
  due_on: '2026-12-20',
  completed_on: null,
  status: 'issued',
  notes: null,
  revision: 1,
  created_at: '2026-11-20T10:00:00+00:00',
  created_by: userId,
  updated_at: '2026-11-20T10:00:00+00:00',
}

function setup(options: {
  checksRole?: boolean
  admin?: boolean
  count?: number
  write?: 'conflict' | 'forbidden'
  noMembership?: boolean
  invalid?: boolean
} = {}) {
  const requests: { table: string; method: string; url: URL; body: unknown }[] = []
  let rows: unknown[] = [options.invalid ? { ...row, amount: '0.001' } : row]
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? 'GET'
    const table = url.pathname.split('/').pop() ?? ''
    const body: unknown = init?.body ? JSON.parse(String(init.body)) : null
    requests.push({ table, method, url, body })
    const response = (data: unknown, status = 200, count?: number) => new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json', ...(count !== undefined ? { 'content-range': `0-${Math.max(count - 1, 0)}/${count}` } : {}) },
    })
    if (table === 'organizations') return response(options.noMembership ? [] : [{ id: organizationId, name: 'Şirket' }])
    if (table === 'organization_memberships') return response(options.noMembership ? [] : [{
      organization_id: organizationId,
      role: options.admin ? 'admin' : 'member',
      checks_role: options.checksRole ? 'accountant' : null,
    }])
    if (method === 'GET') return response(rows, 200, options.count ?? rows.length)
    if (options.write === 'forbidden') return response({ code: '42501', message: 'denied' }, 403)
    if (options.write === 'conflict') return response([])
    if (method === 'DELETE') {
      rows = []
      return response([{ id: row.id }])
    }
    if (typeof body !== 'object' || body === null) throw new Error('Missing cheque mutation body')
    const data = body as Record<string, unknown>
    const saved = {
      ...row,
      direction: typeof data.direction === 'string' ? data.direction : row.direction,
      counterparty: typeof data.counterparty === 'string' ? data.counterparty : row.counterparty,
      check_number: typeof data.check_number === 'string' ? data.check_number : row.check_number,
      bank_name: typeof data.bank_name === 'string' ? data.bank_name : null,
      organization_id: typeof data.organization_id === 'string' ? data.organization_id : row.organization_id,
      amount: typeof data.amount === 'string' ? data.amount : row.amount,
      currency: typeof data.currency === 'string' ? data.currency : row.currency,
      check_date: typeof data.check_date === 'string' ? data.check_date : row.check_date,
      handover_on: typeof data.handover_on === 'string' ? data.handover_on : null,
      due_on: typeof data.due_on === 'string' ? data.due_on : row.due_on,
      completed_on: typeof data.completed_on === 'string' ? data.completed_on : null,
      status: typeof data.status === 'string' ? data.status : row.status,
      notes: typeof data.notes === 'string' ? data.notes : null,
      revision: method === 'POST' ? 1 : 2,
    }
    rows = [saved]
    return response([saved])
  }
  const client = createClient('https://checks-test.supabase.co', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `checks-test-${++clientCounter}` },
    global: { fetch: fetcher },
  })
  vi.spyOn(client.auth, 'getSession').mockResolvedValue({ data: { session: {
    access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer',
    user: { id: userId, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-11-24T00:00:00Z' },
  } }, error: null })
  render(<ChecksWorkspace client={client} />)
  return { requests }
}

afterEach(() => vi.restoreAllMocks())

describe('Supabase çek kayıtları', () => {
  it('aktif üyeye kayıtları gösterir ancak muhasebe rolü olmadan ekleme/düzenleme açmaz', async () => {
    const { requests } = setup()

    expect(await screen.findByText('Tedarikçi')).toBeVisible()
    expect(screen.getAllByText('100,10 TL')).toHaveLength(2)
    expect(screen.getByText('Açık çek tutarı')).toBeVisible()
    expect(screen.queryByLabelText('Para birimi')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Çek ekle' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Çek kaydını düzenle:/ })).not.toBeInTheDocument()
    expect(requests.find(({ table }) => table === 'checks')?.url.searchParams.get('select')).toContain('amount::text')
  })

  it('muhasebe hesabının çek kaydını exact tutar ve organizasyon kapsamıyla oluşturur', async () => {
    const user = userEvent.setup()
    const { requests } = setup({ checksRole: true })
    await user.click(await screen.findByRole('button', { name: 'Çek ekle' }))
    const form = within(screen.getByRole('form', { name: 'Çek kayıt formu' }))
    await user.selectOptions(form.getByLabelText('Çek yönü'), 'received')
    await user.type(form.getByLabelText('Firma / kişi'), 'Müşteri')
    await user.type(form.getByLabelText('Çek numarası'), 'CHK-200')
    await user.type(form.getByLabelText('Banka'), 'Banka B')
    await user.type(form.getByLabelText(/Tutar/), '1250,50')
    await user.clear(form.getByLabelText('Çek üzerindeki tarih'))
    await user.type(form.getByLabelText('Çek üzerindeki tarih'), '20.11.2026')
    await user.type(form.getByLabelText('Vade tarihi'), '20.12.2026')
    await user.click(form.getByRole('button', { name: 'Çek kaydını ekle' }))

    expect(await screen.findByText('Çek kaydı kaydedildi.')).toBeVisible()
    expect(requests.find(({ method }) => method === 'POST')?.body).toEqual({
      organization_id: organizationId,
      direction: 'received',
      counterparty: 'Müşteri',
      check_number: 'CHK-200',
      bank_name: 'Banka B',
      amount: '1250.50',
      currency: 'TRY',
      check_date: '2026-11-20',
      handover_on: null,
      due_on: '2026-12-20',
      completed_on: null,
      status: 'portfolio',
      notes: null,
    })
  })

  it('çakışmada düzenleme girdisini korur ve revizyon filtresi gönderir', async () => {
    const user = userEvent.setup()
    const { requests } = setup({ checksRole: true, write: 'conflict' })

    await user.click(await screen.findByRole('button', { name: 'Çek kaydını düzenle: CHK-100' }))
    const counterparty = screen.getByLabelText('Firma / kişi')
    await user.clear(counterparty)
    await user.type(counterparty, 'Düzeltilmiş taraf')
    await user.click(screen.getByRole('button', { name: 'Değişiklikleri kaydet' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('Kayıt değişmiş')
    expect(counterparty).toHaveValue('Düzeltilmiş taraf')
    expect(screen.queryByText('Çek kaydı kaydedildi.')).not.toBeInTheDocument()
    const update = requests.find(({ method }) => method === 'PATCH')
    expect(update?.url.searchParams.get('revision')).toBe('eq.1')
    expect(update?.url.searchParams.get('id')).toBe(`eq.${row.id}`)
  })

  it('admin için yalnızca silmeyi açar ve audit kaydıyla silme mesajı gösterir', async () => {
    const user = userEvent.setup()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { requests } = setup({ admin: true })

    await user.click(await screen.findByRole('button', { name: 'Çek kaydını sil: CHK-100' }))
    expect(await screen.findByText('Çek kaydı silindi. Denetim geçmişi saklanır.')).toBeVisible()
    expect(requests.find(({ method }) => method === 'DELETE')?.url.searchParams.get('revision')).toBe('eq.1')
    expect(screen.queryByRole('button', { name: /Çek kaydını düzenle:/ })).not.toBeInTheDocument()
  })

  it.each([{ count: 2 }, { invalid: true }])('eksik veya geçersiz yanıtta çek ve özet göstermez: %j', async (options) => {
    setup(options)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByText('Tedarikçi')).not.toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Açık çek' })).not.toBeInTheDocument()
  })

  it('aktif organizasyon üyeliği olmayan kullanıcıya kayıt göstermez', async () => {
    setup({ noMembership: true })
    expect(await screen.findByRole('alert')).toHaveTextContent('Aktif şirket üyeliğiniz yok')
    expect(screen.queryByRole('table', { name: 'Çek kayıtları' })).not.toBeInTheDocument()
  })
})
