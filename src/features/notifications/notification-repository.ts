import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'

const rowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  payment_id: z.uuid(),
  reminder_days: z.union([z.literal(1), z.literal(3)]),
  due_on: z.iso.date(),
  detail: z.string(),
  currency: z.enum(['TRY', 'EUR', 'USD']),
  remaining_amount: z.string(),
  read_at: z.iso.datetime({ offset: true }).nullable(),
  created_at: z.iso.datetime({ offset: true }),
}).transform((row) => ({
  id: row.id,
  organizationId: row.organization_id,
  paymentId: row.payment_id,
  reminderDays: row.reminder_days,
  dueOn: row.due_on,
  detail: row.detail,
  currency: row.currency,
  remainingAmount: row.remaining_amount,
  readAt: row.read_at,
  createdAt: row.created_at,
}))

export type DuePaymentNotification = z.infer<typeof rowSchema>
export type NotificationFailure = 'forbidden' | 'incomplete' | 'unavailable'
export type NotificationResult<T> = { ok: true; value: T } | { ok: false; reason: NotificationFailure }

const failure = (reason: NotificationFailure) => ({ ok: false, reason }) as const

export function localIsoDate(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

export async function loadDuePaymentNotifications(client: SupabaseClient): Promise<NotificationResult<DuePaymentNotification[]>> {
  try {
    const { data: { session }, error: sessionError } = await client.auth.getSession()
    if (sessionError || !session) return failure('forbidden')

    const refresh = await client.rpc('refresh_due_payment_notifications', { today: localIsoDate() })
    if (refresh.error) return failure(refresh.error.code === '42501' ? 'forbidden' : 'unavailable')

    const { data, error, count } = await client
      .from('payment_due_notifications')
      .select('id, organization_id, payment_id, reminder_days, due_on, detail, currency, remaining_amount, read_at, created_at', { count: 'exact' })
      .eq('user_id', session.user.id)
      .order('due_on')
      .order('created_at')

    if (error) return failure(error.code === '42501' ? 'forbidden' : 'unavailable')
    const parsed = z.array(rowSchema).safeParse(data)
    if (!parsed.success) return failure('unavailable')
    if (count !== parsed.data.length) return failure('incomplete')
    return { ok: true, value: parsed.data }
  } catch {
    return failure('unavailable')
  }
}

export async function markNotificationRead(client: SupabaseClient, id: string): Promise<NotificationResult<null>> {
  const { data, error } = await client
    .from('payment_due_notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('id', id)
    .is('read_at', null)
    .select('id')
  if (error) return failure(error.code === '42501' ? 'forbidden' : 'unavailable')
  if (!data || data.length !== 1) return failure('unavailable')
  return { ok: true, value: null }
}

export async function clearNotifications(client: SupabaseClient): Promise<NotificationResult<null>> {
  const { error } = await client
    .from('payment_due_notifications')
    .delete()
    .neq('id', '00000000-0000-0000-0000-000000000000')
  return error ? failure(error.code === '42501' ? 'forbidden' : 'unavailable') : { ok: true, value: null }
}
