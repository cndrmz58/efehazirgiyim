import { createClient } from '@supabase/supabase-js'
import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { NotesPage } from './NotesPage'

const userId = '00000000-0000-4000-8000-000000000001'
const otherUserId = '00000000-0000-4000-8000-000000000002'
const organizationId = '00000000-0000-4000-8000-000000000011'
const otherOrganizationId = '00000000-0000-4000-8000-000000000012'
const row = {
  id: '00000000-0000-4000-8000-000000000021', organization_id: organizationId,
  title: 'Toplantı', description: 'Hazırlık\nGündem detayları', created_by: userId, author_email: 'ekip@example.com',
  created_at: '2026-12-09T10:00:00Z', updated_at: '2026-12-09T10:00:00Z', revision: 1,
}
let sequence = 0

function setup(options: { otherAuthor?: boolean; conflict?: boolean; incomplete?: boolean; invalid?: boolean; multipleOrganizations?: boolean; pendingRead?: Promise<void> } = {}) {
  const requests: { table: string; method: string; url: URL; body: Record<string, unknown> | null }[] = []
  let rows = [{ ...row, ...(options.otherAuthor ? { created_by: otherUserId, author_email: 'diger@example.com' } : {}) }]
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
    if (table === 'organization_memberships') return response([
      { organization_id: organizationId }, ...(options.multipleOrganizations ? [{ organization_id: otherOrganizationId }] : []),
    ])
    if (table !== 'notes') throw new Error(`Unexpected table: ${table}`)
    if (method === 'GET') {
      await options.pendingRead
      return response(options.invalid ? [{ ...row, title: '' }] : rows, options.incomplete ? rows.length + 1 : rows.length)
    }
    if (options.conflict) return response([])
    if (method === 'DELETE') {
      rows = []
      return response([{ id: row.id }])
    }
    if (!body) throw new Error('Missing note mutation body')
    const saved = {
      ...row, title: String(body.title), description: String(body.description),
      revision: method === 'POST' ? 1 : 2,
    }
    rows = [saved]
    return response([saved])
  }
  const client = createClient('https://notes-test.supabase.co', 'test-key', {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: `notes-test-${++sequence}` },
    global: { fetch: fetcher },
  })
  vi.spyOn(client.auth, 'getSession').mockResolvedValue({ data: { session: {
    access_token: 'test-token', refresh_token: 'test-refresh', expires_in: 3600, token_type: 'bearer',
    user: { id: userId, app_metadata: {}, user_metadata: {}, aud: 'authenticated', created_at: '2026-12-09T00:00:00Z' },
  } }, error: null })
  let notify: Parameters<typeof client.auth.onAuthStateChange>[0] | undefined
  vi.spyOn(client.auth, 'onAuthStateChange').mockImplementation((callback) => {
    notify = callback
    return { data: { subscription: { id: 'notes-auth', callback, unsubscribe: vi.fn() } } }
  })
  render(<NotesPage client={client} />)
  return { requests, logout: () => notify?.('SIGNED_OUT', null) }
}

afterEach(() => vi.restoreAllMocks())

describe('Ortak not panosu', () => {
  it('başka üyenin notunu ve e-postasını gösterir; değiştirme kontrollerini açmaz', async () => {
    setup({ otherAuthor: true })
    const card = await screen.findByRole('article', { name: 'Toplantı' })
    expect(within(card).getByText('diger@example.com')).toBeVisible()
    expect(within(card).getByText(/Gündem detayları/)).toBeVisible()
    expect(within(card).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not ekle' })).toBeEnabled()
  })

  it('kendi notunu doğrular, oluşturur, sürümle düzenler ve onayla kalıcı siler', async () => {
    const user = userEvent.setup()
    const { requests } = setup()
    await user.click(await screen.findByRole('button', { name: 'Not ekle' }))
    let form = within(screen.getByRole('form', { name: 'Not formu' }))
    await user.click(form.getByRole('button', { name: 'Kaydet' }))
    expect(form.getByRole('alert')).toHaveTextContent('İşaretli alanları kontrol edin')
    expect(requests.filter(({ method }) => method === 'POST')).toHaveLength(0)
    await user.type(form.getByLabelText('Başlık'), ' Yeni not ')
    await user.type(form.getByLabelText('Açıklama / detaylar'), ' Detaylar ')
    await user.click(form.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByRole('article', { name: 'Yeni not' })).toBeVisible()
    expect(requests.find(({ method }) => method === 'POST')?.body).toEqual({ organization_id: organizationId, title: 'Yeni not', description: 'Detaylar' })
    await user.click(screen.getByRole('button', { name: 'Düzenle: Yeni not' }))
    form = within(screen.getByRole('form', { name: 'Not formu' }))
    await user.clear(form.getByLabelText('Başlık'))
    await user.type(form.getByLabelText('Başlık'), 'Güncel not')
    await user.click(form.getByRole('button', { name: 'Kaydet' }))
    expect(await screen.findByRole('article', { name: 'Güncel not' })).toBeVisible()
    const patch = requests.find(({ method }) => method === 'PATCH')
    expect(patch?.body).toEqual({ title: 'Güncel not', description: 'Detaylar' })
    expect(patch?.url.searchParams.get('revision')).toBe('eq.1')
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    await user.click(screen.getByRole('button', { name: 'Sil: Güncel not' }))
    expect(requests.filter(({ method }) => method === 'DELETE')).toHaveLength(0)
    await user.click(screen.getByRole('button', { name: 'Sil: Güncel not' }))
    expect(await screen.findByRole('heading', { name: 'Henüz not yok' })).toBeVisible()
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('geri alınamaz'))
    const deleted = requests.find(({ method }) => method === 'DELETE')
    expect(deleted?.url.searchParams.get('id')).toBe(`eq.${row.id}`)
    expect(deleted?.url.searchParams.get('revision')).toBe('eq.2')
  })

  it('çakışmada açık taslağı korur ve kapatmaya izin verir', async () => {
    const user = userEvent.setup()
    setup({ conflict: true })
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Toplantı' }))
    const form = within(screen.getByRole('form', { name: 'Not formu' }))
    await user.type(form.getByLabelText('Başlık'), ' taslak')
    await user.click(form.getByRole('button', { name: 'Kaydet' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toHaveTextContent('girdiniz korundu')
    expect(form.getByLabelText('Başlık')).toHaveValue('Toplantı taslak')
    await user.click(form.getByRole('button', { name: 'Vazgeç' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it.each([{ incomplete: true }, { invalid: true }])('eksik veya geçersiz yanıtta kısmi pano göstermez: %j', async (options) => {
    setup(options)
    expect(await screen.findByRole('alert')).toBeVisible()
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not ekle' })).toBeDisabled()
  })

  it('birden fazla üyelikte şirketin açıkça seçilmesini ister', async () => {
    const user = userEvent.setup()
    setup({ multipleOrganizations: true })
    const select = await screen.findByLabelText('Şirket')
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not ekle' })).toBeDisabled()
    await user.selectOptions(select, organizationId)
    expect(screen.getByRole('article', { name: 'Toplantı' })).toBeVisible()
    await user.selectOptions(select, otherOrganizationId)
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Henüz not yok' })).toBeVisible()
  })

  it('çıkışta notları ve açık taslağı temizler', async () => {
    const user = userEvent.setup()
    const { logout } = setup()
    await user.click(await screen.findByRole('button', { name: 'Düzenle: Toplantı' }))
    await act(async () => { await logout() })
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not ekle' })).toBeDisabled()
  })

  it('çıkıştan sonra tamamlanan eski okuma yanıtını yok sayar', async () => {
    let finishRead: (() => void) | undefined
    const pendingRead = new Promise<void>((resolve) => { finishRead = resolve })
    const { requests, logout } = setup({ pendingRead })
    await act(async () => { await Promise.resolve() })
    expect(requests.some(({ table }) => table === 'notes')).toBe(true)
    await act(async () => { await logout() })
    await act(async () => {
      finishRead?.()
      await pendingRead
    })
    expect(screen.queryByRole('article')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Not ekle' })).toBeDisabled()
  })
})
