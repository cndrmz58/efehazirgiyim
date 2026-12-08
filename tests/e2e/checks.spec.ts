import { expect, test } from '@playwright/test'
import { mockSupabase, signIn } from './supabase-mock'

test('muhasebe çek ekler, düzenler ve admin denetimli siler', async ({ context, page, isMobile }) => {
  await mockSupabase(context, { checksRole: 'accountant' })
  const mutations: string[] = []
  page.on('request', (request) => {
    if (request.method() !== 'GET' && request.url().includes('/rest/v1/')) mutations.push(new URL(request.url()).pathname)
  })
  await signIn(page)
  if (isMobile) await page.getByRole('button', { name: 'Menüyü aç' }).click()
  await page.getByRole('navigation', { name: 'Ana menü' }).getByRole('link', { name: 'Çek Yönetimi' }).click()
  await expect(page).toHaveURL('/checks')
  await expect(page.getByRole('heading', { name: 'Çek Yönetimi', level: 1 })).toBeVisible()

  await page.getByRole('button', { name: 'Çek ekle' }).click()
  const form = page.getByRole('form', { name: 'Çek kayıt formu' })
  await expect(form.getByLabel('Para birimi')).toHaveCount(0)
  await form.getByLabel('Çek yönü').selectOption('received')
  await form.getByLabel('Firma / kişi').fill('Müşteri')
  await form.getByLabel('Çek numarası').fill('CHK-200')
  await form.getByLabel('Banka', { exact: true }).fill('Banka B')
  await form.getByLabel(/Tutar/).fill('1250,50')
  await form.locator('#check-checkDate').fill('20.11.2026')
  await form.locator('#check-dueOn').fill('20.12.2026')
  await form.getByRole('button', { name: 'Çek kaydını ekle' }).click()

  await expect(page.getByText('Çek kaydı kaydedildi.')).toBeVisible()
  await expect(page.getByText('Müşteri', { exact: true })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Yatay kaydırılabilir çek kayıt tablosu' }).getByText('1.250,50 TL')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Açık çek' })).toContainText('1.250,50 TL')
  if (isMobile) {
    expect(await page.locator('#main-content').evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true)
    const table = page.getByRole('region', { name: 'Yatay kaydırılabilir çek kayıt tablosu' })
    expect(await table.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true)
  }

  await page.getByRole('button', { name: 'Çek kaydını düzenle: CHK-200' }).click()
  const editForm = page.getByRole('form', { name: 'Çek kayıt formu' })
  await editForm.getByLabel('Durum').selectOption('collected')
  await editForm.locator('#check-completedOn').fill('21.12.2026')
  await editForm.getByRole('button', { name: 'Değişiklikleri kaydet' }).click()
  await expect(page.getByRole('region', { name: 'Çek kayıtları' }).getByText('Tahsil edildi', { exact: true })).toBeVisible()

  page.on('dialog', (dialog) => dialog.accept())
  await page.getByRole('button', { name: 'Çek kaydını sil: CHK-200' }).click()
  await expect(page.getByText('Çek kaydı silindi. Denetim geçmişi saklanır.')).toBeVisible()
  await expect(page.getByText('Müşteri', { exact: true })).toHaveCount(0)
  expect(mutations.every((path) => path.endsWith('/checks'))).toBe(true)
})
