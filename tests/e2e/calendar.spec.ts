import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { mockSupabase, signIn } from './supabase-mock'

async function addPayment(page: Page, detail: string, currency: string, dueOn: string, status: 'unpaid' | 'partial' | 'paid' = 'unpaid') {
  await page.getByRole('button', { name: 'Ödeme Ekle' }).click()
  const form = page.getByRole('form', { name: 'Ödeme formu' })
  await form.locator('#payment-detail').fill(detail)
  await form.locator('#payment-amount').fill('100')
  await form.locator('#payment-currency').selectOption(currency)
  await form.locator('#payment-paymentMethod').selectOption('bank')
  if (dueOn) await form.locator('#payment-dueOn').fill(dueOn)
  if (status === 'partial') await form.locator('#payment-remainingAmount').fill('40')
  if (status === 'paid') {
    await form.locator('#payment-status').selectOption('paid')
    await form.locator('#payment-paidOn').fill(dueOn)
  }
  await form.getByRole('button', { name: 'Ödemeyi kaydet' }).click()
  await expect(form).toBeHidden()
}

test('takvim vadeleri gösterir, ay değiştirir ve doğru ödeme satırına yönlendirir', async ({ context, page, isMobile }) => {
  await mockSupabase(context)
  await signIn(page)
  const dates = await page.evaluate(() => {
    const today = new Date()
    const current = new Date(today.getFullYear(), today.getMonth(), 15)
    const next = new Date(today.getFullYear(), today.getMonth() + 1, 15)
    const input = (date: Date) => `${String(date.getDate()).padStart(2, '0')}.${String(date.getMonth() + 1).padStart(2, '0')}.${date.getFullYear()}`
    const label = (date: Date) => new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' }).format(date)
    return { currentInput: input(current), nextInput: input(next), currentLabel: label(current), nextLabel: label(next) }
  })
  await addPayment(page, 'Açık TL', 'TRY', dates.currentInput)
  await addPayment(page, 'Kısmi EUR', 'EUR', dates.currentInput, 'partial')
  await addPayment(page, 'Ödenmiş', 'TRY', dates.currentInput, 'paid')
  await addPayment(page, 'Vadesiz', 'TRY', '')
  await addPayment(page, 'Sonraki ay', 'USD', dates.nextInput)
  if (isMobile) await page.getByRole('button', { name: 'Menüyü aç' }).click()
  await page.getByRole('link', { name: 'Takvim', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Takvim', level: 1 })).toBeVisible()
  const day = page.getByRole('button', { name: `${dates.currentLabel}: 2 açık ödeme` })
  await expect(day).toBeVisible()
  await expect(day.getByText('Açık TL')).toBeVisible()
  await expect(day.getByText('Kısmi EUR')).toBeVisible()
  await expect(page.getByRole('button', { name: /açık ödeme/ })).toHaveCount(1)
  if (isMobile) {
    await page.setViewportSize({ width: 320, height: 844 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  } else {
    for (const [width, minimumCalendarWidth] of [[1280, 980], [1920, 1500]] as const) {
      await page.setViewportSize({ width, height: 900 })
      const calendar = page.getByRole('region', { name: 'Ödeme takvimi' })
      expect((await calendar.boundingBox())!.width).toBeGreaterThanOrEqual(minimumCalendarWidth)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    }
  }
  const mainBounds = await page.locator('#main-content').boundingBox()
  const headingBounds = await page.locator('.calendar-page .page-heading').boundingBox()
  const calendarBounds = await page.getByRole('region', { name: 'Ödeme takvimi' }).boundingBox()
  expect(headingBounds!.y - mainBounds!.y).toBeLessThanOrEqual(16)
  expect(calendarBounds!.y - (headingBounds!.y + headingBounds!.height)).toBeLessThanOrEqual(16)
  await day.click()
  const dialog = page.getByRole('dialog', { name: dates.currentLabel })
  await expect(dialog.getByText('Açık TL')).toBeVisible()
  await expect(dialog.getByText('Kısmi EUR')).toBeVisible()
  await expect(dialog.getByText('40,00 EUR')).toBeVisible()
  await expect(dialog.getByText('Ödenmiş', { exact: true })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(day).toBeFocused()
  await page.getByRole('button', { name: 'Sonraki ay' }).click()
  await expect(page.getByRole('button', { name: `${dates.nextLabel}: 1 açık ödeme` })).toBeVisible()
  await page.getByRole('button', { name: 'Önceki ay' }).click()
  await day.click()
  await dialog.locator('li').filter({ hasText: 'Kısmi EUR' }).getByRole('link', { name: 'Ödemeye git' }).click()
  await expect(page).toHaveURL(/\/payments\?payment=/)
  const row = page.getByRole('row').filter({ hasText: 'Kısmi EUR' })
  await expect(row).toBeVisible()
  await expect(row).toHaveClass(/payment-row-target/)
  await expect(row).toBeFocused()
})
