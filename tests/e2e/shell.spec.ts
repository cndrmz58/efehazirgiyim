import { expect, test } from '@playwright/test'
import { mockSupabase, openFilters, signIn } from './supabase-mock'

test('hesap adı kaydedilir ve e-posta yalnızca görüntülenir', async ({ context, page, isMobile }) => {
  await mockSupabase(context)
  await signIn(page)
  if (isMobile) await page.getByRole('button', { name: 'Menüyü aç' }).click()
  await page.getByRole('navigation', { name: 'Ana menü' }).getByRole('link', { name: 'Ayarlar' }).click()
  const form = page.getByRole('form', { name: 'Hesap bilgileri' })
  await expect(form.getByText('ekip@example.com')).toBeVisible()
  await form.getByLabel('Ad', { exact: true }).fill(' Ada ')
  await form.getByLabel('Soyad').fill('Yılmaz')
  await form.getByRole('button', { name: 'Bilgileri kaydet' }).click()
  await expect(form.getByRole('status')).toHaveText('Hesap bilgileri kaydedildi.')
  await page.reload()
  await expect(form.getByLabel('Ad', { exact: true })).toHaveValue('Ada')
  await expect(form.getByLabel('Soyad')).toHaveValue('Yılmaz')
  await form.getByLabel('Ad', { exact: true }).fill(' ')
  await form.getByRole('button', { name: 'Bilgileri kaydet' }).click()
  await expect(page.getByRole('alert')).toContainText('Ad ve soyad için 1–80 karakter girin.')
  await expect(form.getByRole('status')).toHaveCount(0)
})

test('ad geçmişi hazır değilse isim kaydedilmez', async ({ context, page }) => {
  await mockSupabase(context, { accountNameHistoryReady: false })
  await signIn(page)
  await page.goto('/settings')
  const form = page.getByRole('form', { name: 'Hesap bilgileri' })
  await form.getByLabel('Ad', { exact: true }).fill('Ada')
  await form.getByLabel('Soyad').fill('Yılmaz')
  await form.getByRole('button', { name: 'Bilgileri kaydet' }).click()
  await expect(page.getByRole('alert')).toContainText('Bilgiler kaydedilemedi')
  await page.reload()
  await expect(form.getByLabel('Ad', { exact: true })).toHaveValue('')
})

test('oturum açılmadan çalışma alanı gösterilmez', async ({ context, page }) => {
  await mockSupabase(context)
  await page.goto('/payments')
  await expect(page).toHaveURL('/giris')
  await expect(page.getByRole('heading', { name: 'Hoş geldiniz' })).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Ana menü' })).toHaveCount(0)
})

test('çalışma alanı logosu küçültülmüş ve gezinme için erişilebilir kalır', async ({ context, page, isMobile }) => {
  await mockSupabase(context)
  await signIn(page)
  const logoLink = page.locator(isMobile ? '.mobile-header .brand-link' : '.desktop-brand')
  const logo = logoLink.getByRole('img', { name: 'EFE Hazır Giyim' })

  for (const width of isMobile ? [320, 390] : [1100, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await expect(logo).toBeVisible()
    const sizes = await logoLink.evaluate((link) => {
      const style = getComputedStyle(link)
      const image = link.querySelector('img')!
      return {
        contentWidth: link.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight),
        imageWidth: image.getBoundingClientRect().width,
      }
    })
    expect(sizes.imageWidth / sizes.contentWidth).toBeCloseTo(0.7, 2)
  }

  await page.goto('/cashbook')
  await logoLink.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL('/payments')
})

test('Kasa Defteri salt okunur olarak masaüstünde ve mobilde açılır', async ({ context, page, isMobile }) => {
  await mockSupabase(context)
  await signIn(page)
  const menu = page.getByRole('navigation', { name: 'Ana menü' })
  if (isMobile) await page.getByRole('button', { name: 'Menüyü aç' }).click()
  await menu.getByRole('link', { name: 'Kasa Defteri' }).click()
  await expect(page).toHaveURL('/cashbook')
  await expect(page.getByRole('heading', { name: 'Kasa Defteri', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Kayıt ekle' })).toBeDisabled()
  await expect(page.getByRole('table', { name: 'Kasa hareketleri' }).getByRole('columnheader')).toHaveText([
    'Tarih', 'Açıklama', 'İşlem Türü', 'Borç (Giren)', 'Alacak (Çıkan)',
  ])
  await expect(page.getByRole('heading', { name: 'Henüz kasa kaydı yok' })).toBeVisible()
  const balanceSummary = page.getByRole('region', { name: 'Seçilen ayın kasa özeti' })
  const currentPeriod = await page.evaluate(() => {
    const date = new Date()
    const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']
    return `${months[date.getMonth()]} ${date.getFullYear()}`
  })
  await expect(balanceSummary.getByRole('heading', { name: `${currentPeriod} — Güncel Bakiye` })).toBeVisible()
  await expect(balanceSummary.getByText('0,00 TL')).toHaveCount(3)
  const tableTop = await page.locator('.cashbook').evaluate((element) => element.getBoundingClientRect().top)
  expect(tableTop).toBeLessThanOrEqual(isMobile ? 520 : 330)
  await expect(page.getByRole('columnheader', { name: 'Tarih', exact: true })).toBeInViewport()
  expect(await page.locator('#main-content').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  const cashbookRegion = page.getByRole('region', { name: 'Yatay kaydırılabilir kasa defteri tablosu' })
  await cashbookRegion.focus()
  await expect(cashbookRegion).toBeFocused()
  if (isMobile) {
    await expect(menu).toBeHidden()
    expect(await cashbookRegion.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
  }
  const monthBar = page.getByRole('navigation', { name: 'Kasa defteri ayları' })
  await expect(monthBar.getByRole('button', { name: currentPeriod })).toHaveAttribute('aria-pressed', 'true')
  expect(await monthBar.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
  await monthBar.getByRole('button', { name: 'Aralık 2027' }).click()
  await expect(page.getByRole('heading', { name: 'Aralık 2027 — Kasa hareketleri' })).toBeVisible()
  await expect(balanceSummary.getByRole('heading', { name: 'Aralık 2027 — Güncel Bakiye' })).toBeVisible()
  await monthBar.getByRole('button', { name: 'Ocak 2027' }).focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('heading', { name: 'Ocak 2027 — Kasa hareketleri' })).toBeVisible()
  await expect(balanceSummary.getByRole('heading', { name: 'Ocak 2027 — Güncel Bakiye' })).toBeVisible()
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  expect(await monthBar.evaluate((element) => element.getBoundingClientRect().bottom === window.innerHeight)).toBe(true)
  await expect(monthBar.getByRole('button', { name: 'Ocak 2027' })).toBeInViewport()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Kasa Defteri', level: 1 })).toBeVisible()
  await expect(monthBar.getByRole('button', { name: currentPeriod })).toHaveAttribute('aria-pressed', 'true')
})

test('kasa defteri kaydırılırken masaüstü menüsü sabit ve erişilebilir kalır', async ({ context, page, isMobile }) => {
  test.skip(isMobile, 'Masaüstü yan menüsü için')
  await page.setViewportSize({ width: 1100, height: 600 })
  await page.clock.install({ time: new Date('2026-11-24T12:00:00') })
  await mockSupabase(context)
  const entries = Array.from({ length: 25 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    organization_id: '00000000-0000-4000-8000-000000000011',
    entry_on: '2026-11-24', description: `Kasa kaydı ${index + 1}`, entry_type: 'Gelen Para',
    incoming: '1.00', outgoing: '0.00', revision: 1,
    created_at: '2026-11-24T00:00:00Z', updated_at: '2026-11-24T00:00:00Z',
  }))
  await context.route('**/rest/v1/cashbook_entries**', (route) => route.fulfill({
    json: entries, headers: {
      'access-control-allow-origin': '*', 'access-control-expose-headers': 'content-range',
      'content-range': `0-${entries.length - 1}/${entries.length}`,
    },
  }))
  await signIn(page)
  await page.goto('/cashbook')
  await expect(page.getByText('Kasa kaydı 1', { exact: true })).toBeVisible()

  const sidebar = page.locator('#primary-navigation')
  const initialTop = await sidebar.evaluate((element) => element.getBoundingClientRect().top)
  await page.mouse.move(900, 400)
  await page.mouse.wheel(0, 1000)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
  expect(Math.abs(await sidebar.evaluate((element) => element.getBoundingClientRect().top) - initialTop)).toBeLessThanOrEqual(1)
  expect(await sidebar.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
  await sidebar.evaluate((element) => { element.scrollTop = element.scrollHeight })
  await expect(sidebar.getByRole('link', { name: 'Ayarlar' })).toBeInViewport()
})

test('üretim çıktısında tablo ve gezinme ekran boyutuna uyum sağlar', async ({ context, page, isMobile }) => {
  await mockSupabase(context)
  await signIn(page)
  await expect(page.getByRole('heading', { name: 'Ödemeler', level: 1 })).toBeVisible()

  const menu = page.getByRole('navigation', { name: 'Ana menü' })
  if (isMobile) {
    await expect(menu).toBeHidden()
    await page.getByRole('button', { name: 'Menüyü aç' }).click()
    await expect(menu).toBeVisible()
  } else {
    await expect(menu).toBeVisible()
  }

  await expect(menu.getByRole('link')).toHaveText(['Genel Bakış', 'Ödemeler', 'Kasa Defteri', 'Çek Yönetimi', 'Takvim', 'Firmalar', 'Notlar', 'Ayarlar'])
  await expect(menu.getByText('Belgeler', { exact: true })).toHaveCount(0)
  const settings = menu.getByRole('link', { name: 'Ayarlar' })
  await expect(settings).toBeVisible()

  await menu.getByRole('link', { name: 'Genel Bakış' }).click()
  await expect(page.getByRole('heading', { name: 'Genel Bakış', level: 1 })).toBeVisible()
  if (isMobile) await expect(menu).toBeHidden()

  if (isMobile) await page.getByRole('button', { name: 'Menüyü aç' }).click()
  await menu.getByRole('link', { name: 'Firmalar' }).click()
  await expect(page).toHaveURL('/firms')
  await expect(page.getByRole('heading', { name: 'Henüz firma kaydı yok' })).toBeVisible()
  if (isMobile) await page.getByRole('button', { name: 'Menüyü aç' }).click()
  await menu.getByRole('link', { name: 'Firmalar' }).focus()
  await page.keyboard.press('Tab')
  await expect(menu.getByRole('link', { name: 'Notlar' })).toBeFocused()
  await menu.getByRole('link', { name: 'Ödemeler' }).click()
  await expect(page).toHaveURL('/payments')
  const pageFits = await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)
  expect(pageFits).toBe(true)
  const tableRegion = page.getByRole('region', { name: 'Ödeme tablosu' })
  await expect(tableRegion).toBeVisible()
  if (isMobile) {
    expect(await tableRegion.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
  }

  await expect(page.getByText('Test modu')).toHaveCount(0)
  await openFilters(page, isMobile)
  await expect(page.getByRole('combobox', { name: 'Para birimi' })).toHaveValue('TRY')
})
