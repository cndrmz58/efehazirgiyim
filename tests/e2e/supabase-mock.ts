import type { BrowserContext, Page, Route } from '@playwright/test'
import { expect } from '@playwright/test'

// In-memory stand-in for Supabase Auth and PostgREST. No request leaves the browser.
const userId = '00000000-0000-4000-8000-000000000001'
const organizationId = '00000000-0000-4000-8000-000000000011'

type Row = Record<string, unknown> & { id: string; revision: number }

const encode = (value: object) => btoa(JSON.stringify(value)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')

function session(userMetadata: Record<string, unknown> = {}) {
  const expiresAt = Math.floor(Date.now() / 1000) + 3600
  const user = { id: userId, aud: 'authenticated', role: 'authenticated', email: 'ekip@example.com', app_metadata: {}, user_metadata: userMetadata, created_at: '2026-11-19T00:00:00Z' }
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, role: 'authenticated', exp: expiresAt })}.signature`,
    token_type: 'bearer', expires_in: 3600, expires_at: expiresAt, refresh_token: 'refresh-token', user,
  }
}

function filters(url: URL) {
  return [...url.searchParams].filter(([, value]) => value.startsWith('eq.')).map(([key, value]) => [key, value.slice(3)] as const)
}

const matches = (row: Row, conditions: readonly (readonly [string, string])[]) =>
  conditions.every(([key, value]) => String(row[key]) === value)

export async function mockSupabase(context: BrowserContext, options: {
  cashbookRole?: 'accountant' | null
  checksRole?: 'accountant' | null
  firmsRole?: 'accountant' | null
  accountNameHistoryReady?: boolean
} = {}) {
  const paymentRows: Row[] = []
  const cashbookRows: Row[] = []
  const checksRows: Row[] = []
  const notesRows: Row[] = []
  const firmsRows: Row[] = []
  let sequence = 0
  let userMetadata: Record<string, unknown> = {}

  await context.route('**/auth/v1/**', async (route: Route) => {
    const url = new URL(route.request().url())
    if (url.pathname.endsWith('/token')) return route.fulfill({ json: session(userMetadata) })
    if (url.pathname.endsWith('/user')) {
      if (route.request().method() === 'PUT') {
        const body = route.request().postDataJSON() as { data?: Record<string, unknown> }
        userMetadata = { ...userMetadata, ...body.data }
      }
      return route.fulfill({ json: session(userMetadata).user })
    }
    if (url.pathname.endsWith('/logout')) return route.fulfill({ status: 204 })
    return route.fulfill({ status: 404, json: {} })
  })

  await context.route('**/rest/v1/**', async (route: Route) => {
    const request = route.request()
    const url = new URL(request.url())
    const table = url.pathname.split('/').pop()
    const method = request.method()

    if (table === 'set_account_name') {
      if (options.accountNameHistoryReady === false) return route.fulfill({ status: 503, json: { message: 'History unavailable' } })
      const body = request.postDataJSON() as { expected_user_id: string; first_name: string; last_name: string }
      if (body.expected_user_id !== userId) return route.fulfill({ status: 403, json: { message: 'Account mismatch' } })
      userMetadata = { ...userMetadata, first_name: body.first_name, last_name: body.last_name }
      return route.fulfill({ status: 204 })
    }
    if (method === 'GET' && table === 'organizations') {
      return route.fulfill({ json: [{ id: organizationId, name: 'Şirket' }] })
    }
    if (method === 'GET' && table === 'organization_memberships') {
      return route.fulfill({ json: [{
        organization_id: organizationId,
        role: 'admin',
        payment_role: null,
        cashbook_role: options.cashbookRole ?? null,
        checks_role: options.checksRole ?? null,
        firms_role: options.firmsRole ?? null,
      }] })
    }
    if (method === 'GET' && table === 'payment_creator_labels') {
      return route.fulfill({ json: [{ organization_id: organizationId, user_id: userId, display_name: 'Muhasebe' }], headers: {
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'content-range',
        'content-range': '0-0/1',
      } })
    }
    if (method === 'GET' && table === 'payment_historical_creator_labels') {
      return route.fulfill({ json: [], headers: {
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'content-range',
        'content-range': '*/0',
      } })
    }
    const tables: Record<string, Row[]> = { payments: paymentRows, cashbook_entries: cashbookRows, checks: checksRows, notes: notesRows, firms: firmsRows }
    const rows = table ? tables[table] : undefined
    if (!rows) return route.fulfill({ status: 404, json: {} })

    const conditions = filters(url)
    if (method === 'GET') {
      return route.fulfill({ json: rows, headers: {
        'access-control-allow-origin': '*',
        'access-control-expose-headers': 'content-range',
        'content-range': rows.length ? `0-${rows.length - 1}/${rows.length}` : '*/0',
      } })
    }
    if (method === 'POST') {
      const now = new Date(Date.now() + sequence).toISOString()
      sequence += 1
      const row: Row = {
        ...request.postDataJSON() as Record<string, unknown>,
        id: `00000000-0000-4000-8000-${String(sequence).padStart(12, '0')}`,
        revision: 1, created_at: now, created_by: userId, updated_at: now,
        ...(table === 'notes' ? { author_email: session().user.email } : {}),
        ...(table === 'firms' ? { updated_by: userId } : {}),
      }
      rows.unshift(row)
      return route.fulfill({ status: 201, json: table === 'payments' ? row : [row] })
    }
    const index = rows.findIndex((row) => matches(row, conditions))
    const target = rows[index]
    if (!target) return route.fulfill({ json: [] })
    if (method === 'PATCH') {
      const updated: Row = { ...target, ...request.postDataJSON() as Record<string, unknown>, revision: target.revision + 1, updated_at: new Date().toISOString() }
      rows[index] = updated
      return route.fulfill({ json: [updated] })
    }
    if (method === 'DELETE') {
      rows.splice(index, 1)
      return route.fulfill({ json: [{ id: target.id }] })
    }
    return route.fulfill({ status: 405, json: {} })
  })
}

export async function signIn(page: Page) {
  await page.goto('/giris')
  await page.getByLabel('Kurumsal e-posta').fill('ekip@example.com')
  await page.getByLabel('Parola').fill('ornek-parola-123')
  await page.getByRole('button', { name: 'Giriş yap' }).click()
  await expect(page).toHaveURL('/payments')
  await expect(page.getByRole('button', { name: 'Ödeme Ekle' })).toBeEnabled()
}

// Mobil görünümde katlanır filtre grubunu açar; masaüstünde işlem yapmaz.
export async function openFilters(page: Page, isMobile: boolean | undefined) {
  if (!isMobile) return
  const toggle = page.getByRole('button', { name: /^Filtreler( \(\d+\))?$/ })
  if (await toggle.getAttribute('aria-expanded') !== 'true') await toggle.click()
}
