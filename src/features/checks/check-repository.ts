import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Failure, Result } from '../payments/payment-repository'
import { checkInputSchema, checkRecordSchema, type CheckInput, type CheckRecord } from './check-model'

const columns = 'id, organization_id, direction, counterparty, check_number, bank_name, amount::text, currency, check_date, handover_on, due_on, completed_on, status, notes, revision, created_at, created_by, updated_at'
const rowSchema = z.object({
  id: z.uuid(),
  organization_id: z.uuid(),
  direction: z.string(),
  counterparty: z.string(),
  check_number: z.string(),
  bank_name: z.string().nullable(),
  amount: z.string(),
  currency: z.string(),
  check_date: z.string(),
  handover_on: z.string().nullable(),
  due_on: z.string(),
  completed_on: z.string().nullable(),
  status: z.string(),
  notes: z.string().nullable(),
  revision: z.number(),
  created_at: z.string(),
  created_by: z.uuid().nullable(),
  updated_at: z.string(),
})

const organizationRowSchema = z.object({ id: z.uuid(), name: z.string() })
const membershipRowSchema = z.object({
  organization_id: z.uuid(),
  role: z.enum(['admin', 'member']),
  checks_role: z.literal('accountant').nullable(),
})

export type ChecksOrganization = { id: string; name: string; canEdit: boolean; canDelete: boolean }
export type ChecksWorkspace = { userId: string; organizations: ChecksOrganization[]; checks: CheckRecord[] }

const failure = (reason: Failure) => ({ ok: false, reason }) as const

function classify(error: { code?: string } | null | undefined): Failure {
  if (error?.code === '42501') return 'forbidden'
  if (error?.code && ['23502', '23503', '23505', '23514', '22P02', '22003', '22007', '22008'].includes(error.code)) return 'invalid'
  return 'unavailable'
}

function toCheck(row: unknown): CheckRecord | null {
  const parsed = rowSchema.safeParse(row)
  if (!parsed.success) return null
  const value = parsed.data
  const check = checkRecordSchema.safeParse({
    id: value.id,
    organizationId: value.organization_id,
    direction: value.direction,
    counterparty: value.counterparty,
    checkNumber: value.check_number,
    bankName: value.bank_name ?? '',
    amount: value.amount,
    currency: value.currency,
    checkDate: value.check_date,
    handoverOn: value.handover_on ?? '',
    dueOn: value.due_on,
    completedOn: value.completed_on ?? '',
    status: value.status,
    notes: value.notes ?? '',
    revision: value.revision,
    createdAt: value.created_at,
    createdBy: value.created_by,
    updatedAt: value.updated_at,
  })
  return check.success ? check.data : null
}

function toChecks(rows: readonly unknown[]): CheckRecord[] | null {
  const checks = rows.map(toCheck)
  return checks.every((check): check is CheckRecord => check !== null) ? checks : null
}

export async function loadChecks(client: SupabaseClient): Promise<Result<ChecksWorkspace>> {
  try {
    const { data: { session }, error: sessionError } = await client.auth.getSession()
    if (sessionError || !session) return failure('forbidden')
    const [organizations, memberships, records] = await Promise.all([
      client.from('organizations').select('id, name').order('name'),
      client.from('organization_memberships').select('organization_id, role, checks_role')
        .eq('user_id', session.user.id).eq('active', true),
      client.from('checks').select(columns, { count: 'exact' }).order('due_on').order('id'),
    ])
    const queryError = organizations.error ?? memberships.error ?? records.error
    if (queryError) return failure(classify(queryError))

    const parsedOrganizations = z.array(organizationRowSchema).safeParse(organizations.data)
    const parsedMemberships = z.array(membershipRowSchema).safeParse(memberships.data)
    const parsedChecks = toChecks(records.data ?? [])
    if (!parsedOrganizations.success || !parsedMemberships.success || !parsedChecks) return failure('unavailable')
    if (records.count !== parsedChecks.length) return failure('incomplete')

    const membershipsByOrganization = new Map(parsedMemberships.data.map((membership) => [membership.organization_id, membership]))
    return {
      ok: true,
      value: {
        userId: session.user.id,
        checks: parsedChecks,
        organizations: parsedOrganizations.data.flatMap(({ id, name }) => {
          const membership = membershipsByOrganization.get(id)
          return membership
            ? [{ id, name, canEdit: membership.checks_role === 'accountant', canDelete: membership.role === 'admin' }]
            : []
        }),
      },
    }
  } catch {
    return failure('unavailable')
  }
}

function editableFields(input: CheckInput) {
  return {
    direction: input.direction,
    counterparty: input.counterparty,
    check_number: input.checkNumber,
    bank_name: input.bankName || null,
    amount: input.amount,
    currency: input.currency,
    check_date: input.checkDate,
    handover_on: input.handoverOn || null,
    due_on: input.dueOn,
    completed_on: input.completedOn || null,
    status: input.status,
    notes: input.notes || null,
  }
}

export async function saveCheck(
  client: SupabaseClient,
  input: CheckInput,
  original?: CheckRecord,
): Promise<Result<CheckRecord>> {
    const parsedInput = checkInputSchema.safeParse(input)
    if (!parsedInput.success) return failure('invalid')
    if (original && parsedInput.data.organizationId !== original.organizationId) return failure('forbidden')
  try {
    const query = original
        ? client.from('checks').update(editableFields(parsedInput.data)).eq('id', original.id).eq('revision', original.revision)
        : client.from('checks').insert({ organization_id: parsedInput.data.organizationId, ...editableFields(parsedInput.data) })
    const { data, error } = await query.select(columns)
    if (error) return failure(classify(error))
      if (!data || data.length === 0) return failure(original ? 'conflict' : 'unavailable')
    const saved = toCheck(data[0])
    return saved ? { ok: true, value: saved } : failure('unavailable')
  } catch {
    return failure('unavailable')
  }
}

export async function deleteCheck(client: SupabaseClient, check: CheckRecord): Promise<Result<null>> {
  try {
    const { data, error } = await client.from('checks').delete()
      .eq('id', check.id).eq('revision', check.revision).select('id')
    if (error) return failure(classify(error))
    return data?.length === 1 ? { ok: true, value: null } : failure('conflict')
  } catch {
    return failure('unavailable')
  }
}
