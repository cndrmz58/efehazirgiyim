import { createClient } from '@supabase/supabase-js'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FirmsPage } from './FirmsPage'

const userId = '00000000-0000-4000-8000-000000000001'
const organizationId = '00000000-0000-4000-8000-000000000011'
const otherOrganizationId = '00000000-0000-4000-8000-000000000012'
const row = {
  id: '00000000-0000-4000-8000-000000000021', organization_id: organizationId,
  name: 'Işık Tekstil', contact_person: 'Firma Yetkilisi', phone: '02120000000', email: 'iletisim@example.com',
  address: 'Firma adresi', tax_office: 'Vergi Dairesi', tax_number: '0012345678', notes: 'Firma açıklaması',
  created_by: userId, updated_by: userId, created_at: '2026-12-09T10:00:00Z', updated_at: '2026-12-09T10:00:00Z', revision: 1,
}
let sequence = 0

function setup(options: {
  accountant?: boolean; admin?: boolean; conflict?: boolean; incomplete?: boolean; invalid?: boolean
  multipleOrganizations?: boolean; pendingRead?: Promise<void>
} = {}) {
  const requests: { table: string; method: string; url: URL; body: Record<string, unknown> | null }[] = []
  let rows = [row]
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    const method = init?.method ?? 'GET'
    const table = url.pathname.split('/').pop() ?? ''
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : null
    requests.push({ table, method, url, body })
    const response = (data: unknown, count?: number) => new Response(JSON.stringify(data), {
      status: 200, headers: { 'content-type': 'application/json', ...(count !== undefined ? { 'content-range': `0-${Math.max(count - 1, 0)}/${count}` } : {}) },
    })
    if (table === 'organizations') return response([
      { id: organizationId, name: 'Şirket A' }, ...(options.multipleOrganizations ? [{ id: otherOrganizationId, name: 'Şirket B' }] : []),
    ])
    if (table === 'organization_memberships') {
      const membership = { role: options.admin ? 'admin' : 'member', firms_role: options.accountant ? 'accountant' : null, payment_role: 'manager', checks_role: 'accountant', cashbook_role: 'accountant' }
      return response([
        { ...membership, organization_id: organizationId },
        ...(options.multipleOrganizations ? [{ ...membership, organization_id: otherOrganizationId }] : []),
      ])
    }
    if (table !== 'firms') throw new Error(`Unexpected table: ${table}`)
    if (method === 'GET') {
      await options.pendingRead
      return response(options.invalid ? [{ ...row, name: '' }] : rows, options.incomplete ? rows.length + 1 : rows.length)
    }
    if (options.conflict) return response([])
    if (method === 'DELETE') {
      rows = []
      return response([{ id: row.id }])
    }
    if (!body) throw new Error('Missing firm mutation body')
    const saved = {
      ...row, name: String(body.name), contact_person: String(body.contact_person), phone: String(body.phone),
      email: String(body.email), address: String(body.address), tax_office: String(body.tax_office),
      tax_number: String(body.tax_number), notes: String(body.notes), revision: method === 'POST' ? 1 : 2,
    }
    rows = [saved]
    return response([saved])
  }
  const client = createClient('https://firms-test.supabase.co', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `firms-test-${++sequence}` },
    global: { fetch: fetcher },
  })
  vi.spyOn(client.auth, 'getSession').mockResolvedValue({ data: { session: {
    access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer',
    user: { id: userId, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-12-09T00:00:00Z' },
  } }, error: null })
  let notify: Parameters<typeof client.auth.onAuthStateChange>[0] | undefined
  vi.spyOn(client.auth, 'onAuthStateChange').mockImplementation((callback) => {
    notify = callback
    return { data: { subscription: { id: 'firms-auth', callback, unsubscribe: vi.fn() } } }
  })
  render(<FirmsPage client={client} />)
  return { requests, logout: () => notify?.('SIGNED_OUT', null) }
}

afterEach(() => vi.restoreAllMocks())

describe('Kalıcı firma rehberi', () => {
  it('üye firma detaylarını okur ve Türkçe arar; başka modül rolleri yazma yetkisi vermez', async () => {
    const user = userEvent.setup()
    setup()
    await screen.findByText('Işık Tekstil')
    expect(screen.getByRole('columnheader', { name: 'Açıklama / notlar' })).toBeVisible()
    expect(screen.getByRole('cell', { name: 'Firma açıklaması' })).toBeVisible()
    expect(screen.getByRole('button', { name: 'Firma ekle' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: /Düzenle:/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Sil:/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Detaylar: Işık Tekstil' }))
    const dialog = within(screen.getByRole('dialog', { name: 'Işık Tekstil' }))
    expect(dialog.getByText('0012345678')).toBeVisible()
    expect(dialog.getByText('Firma adresi')).toBeVisible()
    expect(dialog.getByText('Firma açıklaması')).toBeVisible()
    await user.click(dialog.getByRole('button', { name: 'Kapat' }))
    await user.type(screen.getByRole('searchbox', { name: 'Firma ara' }), 'IŞIK')
    expect(screen.getByText('Işık Tekstil')).toBeVisible()
    await user.clear(screen.getByRole('searchbox', { name: 'Firma ara' }))
    await user.type(screen.getByRole('searchbox', { name: 'Firma ara' }), 'eşleşmeyen')
    expect(screen.getByRole('heading', { name: 'Aramaya uygun firma bulunamadı' })).toBeVisible()
  })

  it('muhasebe ekleyip düzenler, vergi numarasının başındaki sıfırları korur; silemez', async () => {
    const user = userEvent.setup()
    const { requests } = setup({ accountant: true })
    await screen.findByText('Işık Tekstil')
    expect(screen.queryByRole('button', { name: /Sil:/ })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Firma ekle' }))
    const form = within(screen.getByRole('form', { name: 'Firma formu' }))
    await user.click(form.getByRole('button', { name: 'Kaydet' }))
    expect(form.getByRole('alert')).toHaveTextContent('İşaretli alanları kontrol edin')
    await user.type(form.getByLabelText('Firma adı / ticari unvan'), ' Yeni Firma ')
    await user.type(form.getByLabelText('E-posta'), 'gecersiz')
    await user.click(form.getByRole('button', { name: 'Kaydet' }))
    expect(requests.filter(({ method }) => method === 'POST')).toHaveLength(0)
    await user.clear(form.getByLabelText('E-posta'))
    await user.type(form.getByLabelText('Vergi numarası'), '0011223344')
    await user.click(form.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Yeni Firma')).toBeVisible()
    expect(requests.find(({ method }) => method === 'POST')?.body).toEqual({
      organization_id: organizationId, name: 'Yeni Firma', contact_person: '', phone: '', email: '', address: '',
      tax_office: '', tax_number: '0011223344', notes: '',
    })
    await user.click(screen.getByRole('button', { name: 'Düzenle: Yeni Firma' }))
    const edit = within(screen.getByRole('form', { name: 'Firma formu' }))
    expect(edit.getByLabelText('Vergi numarası')).toHaveValue('0011223344')
    await user.type(edit.getByLabelText('Yetkili kişi'), 'Yetkili')
    await user.click(edit.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByText('Yetkili')).toBeVisible()
    const patch = requests.find(({ method }) => method === 'PATCH')
    expect(patch?.url.searchParams.get('revision')).toBe('eq.1')
    expect(patch?.body).not.toHaveProperty('organization_id')
    expect(patch?.body).not.toHaveProperty('created_by')
  })

  it('yöneticiye ekleme/düzenleme ve onaylı, sürüm kontrollü silme açar', async () => {
    const user = userEvent.setup()
    const { requests } = setup({ admin: true })
    const remove = await screen.findByRole('button', { name: 'Sil: Işık Tekstil' })
    expect(screen.getByRole('button', { name: 'Firma ekle' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Düzenle: Işık Tekstil' })).toBeEnabled()
    vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await user.click(remove)
    expect(requests.filter(({ method }) => method === 'DELETE')).toHaveLength(0)
    await user.click(remove)
    expect(await screen.findByRole('heading', { name: 'Henüz firma kaydı yok' })).toBeVisible()
    const deleted = requests.find(({ method }) => method === 'DELETE')
    expect(deleted?.url.searchParams.get('id')).toBe(`eq.${row.id}`)
    expect(deleted?.url.searchParams.get('revision')).toBe('eq.1')
  })

  it('çakışmada taslağı korur ve kapatılmasına izin verir', async () => {
    const user = userEvent.setup()
    setup({ accountant: true, conflict: true })
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Işık Tekstil' }))
    const dialog = within(screen.getByRole('dialog'))
    await user.type(dialog.getByLabelText('Firma adı / ticari unvan'), ' taslak')
    await user.click(dialog.getByRole('button', { name: 'Kaydet' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('girdiniz korundu')
    expect(dialog.getByLabelText('Firma adı / ticari unvan')).toHaveValue('Işık Tekstil taslak')
    await user.click(dialog.getByRole('button', { name: 'Vazgeç' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([{ incomplete: true }, { invalid: true }])('eksik veya geçersiz yanıtta kısmi rehber göstermez: %j', async (options) => {
    setup({ ...options, admin: true })
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Firma ekle' })).toBeDisabled()
  })

  it('çoklu üyelikte şirket seçimini zorunlu tutar ve şirket değişiminde aramayı temizler', async () => {
    const user = userEvent.setup()
    setup({ multipleOrganizations: true, accountant: true })
    const select = await screen.findByLabelText('Şirket')
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Firma ekle' })).toBeDisabled()
    await user.selectOptions(select, organizationId)
    expect(screen.getByText('Işık Tekstil')).toBeVisible()
    await user.type(screen.getByRole('searchbox', { name: 'Firma ara' }), 'IŞIK')
    await user.selectOptions(select, otherOrganizationId)
    expect(screen.queryByText('Işık Tekstil')).not.toBeInTheDocument()
    expect(screen.getByRole('searchbox', { name: 'Firma ara' })).toHaveValue('')
  })

  it('çıkışta şirket verilerini ve açık formu temizler', async () => {
    const user = userEvent.setup()
    const { logout } = setup({ accountant: true })
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Işık Tekstil' }))
    await act(async () => { await logout() })
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('çıkıştan sonra tamamlanan eski rehber yanıtını göstermez', async () => {
    let finishRead: (() => void) | undefined
    const pendingRead = new Promise<void>((resolve) => { finishRead = resolve })
    const { requests, logout } = setup({ pendingRead })
    await act(async () => { await Promise.resolve() })
    expect(requests.some(({ table }) => table === 'firms')).toBe(true)
    await act(async () => { await logout() })
    await act(async () => { finishRead?.(); await pendingRead })
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Firma ekle' })).toBeDisabled()
  })
})
