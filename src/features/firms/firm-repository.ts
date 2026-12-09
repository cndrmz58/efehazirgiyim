import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Failure, Result } from '../payments/payment-repository'
import { firmInputSchema, firmRecordSchema, type FirmInput, type FirmRecord } from './firm-model'

const columns = 'id, organization_id, name, contact_person, phone, email, address, tax_office, tax_number, notes, created_by, updated_by, created_at, updated_at, revision'
const rowSchema = z.object({
  id: z.uuid(), organization_id: z.uuid(), name: z.string(), contact_person: z.string(), phone: z.string(),
  email: z.string(), address: z.string(), tax_office: z.string(), tax_number: z.string(), notes: z.string(),
  created_by: z.uuid(), updated_by: z.uuid(), created_at: z.string(), updated_at: z.string(), revision: z.number(),
}).transform((row) => ({
  id: row.id, organizationId: row.organization_id, name: row.name, contactPerson: row.contact_person,
  phone: row.phone, email: row.email, address: row.address, taxOffice: row.tax_office, taxNumber: row.tax_number,
  notes: row.notes, createdBy: row.created_by, updatedBy: row.updated_by,
  createdAt: row.created_at, updatedAt: row.updated_at, revision: row.revision,
})).pipe(firmRecordSchema)
const organizationSchema = z.object({ id: z.uuid(), name: z.string() })
const membershipSchema = z.object({
  organization_id: z.uuid(), role: z.enum(['admin', 'member']), firms_role: z.literal('accountant').nullable(),
})

export type FirmsOrganization = { id: string; name: string; canEdit: boolean; canDelete: boolean }
export type FirmsWorkspace = { userId: string; organizations: FirmsOrganization[]; firms: FirmRecord[] }
const failure = (reason: Failure) => ({ ok: false, reason }) as const

function classify(error: { code?: string } | null): Failure {
  if (error?.code === '42501') return 'forbidden'
  if (error?.code && ['23502', '23503', '23514', '22P02'].includes(error.code)) return 'invalid'
  return 'unavailable'
}

export async function loadFirms(client: SupabaseClient): Promise<Result<FirmsWorkspace>> {
  try {
    const { data: { session }, error } = await client.auth.getSession()
    if (error || !session) return failure('forbidden')
    const [organizations, memberships, records] = await Promise.all([
      client.from('organizations').select('id, name').order('name'),
      client.from('organization_memberships').select('organization_id, role, firms_role').eq('user_id', session.user.id).eq('active', true),
      client.from('firms').select(columns, { count: 'exact' }).order('name').order('id'),
    ])
    const queryError = organizations.error ?? memberships.error ?? records.error
    if (queryError) return failure(classify(queryError))
    const parsedOrganizations = z.array(organizationSchema).safeParse(organizations.data)
    const parsedMemberships = z.array(membershipSchema).safeParse(memberships.data)
    const parsedFirms = z.array(rowSchema).safeParse(records.data)
    if (!parsedOrganizations.success || !parsedMemberships.success || !parsedFirms.success) return failure('unavailable')
    if (records.count !== parsedFirms.data.length) return failure('incomplete')
    const byOrganization = new Map(parsedMemberships.data.map((membership) => [membership.organization_id, membership]))
    const accessible = parsedOrganizations.data.flatMap(({ id, name }) => {
      const membership = byOrganization.get(id)
      return membership ? [{
        id, name, canEdit: membership.role === 'admin' || membership.firms_role === 'accountant', canDelete: membership.role === 'admin',
      }] : []
    })
    if (parsedFirms.data.some((firm) => !accessible.some(({ id }) => id === firm.organizationId))) return failure('unavailable')
    return { ok: true, value: { userId: session.user.id, organizations: accessible, firms: parsedFirms.data } }
  } catch {
    return failure('unavailable')
  }
}

export async function saveFirm(client: SupabaseClient, input: FirmInput, original?: FirmRecord): Promise<Result<FirmRecord>> {
  const parsed = firmInputSchema.safeParse(input)
  if (!parsed.success) return failure('invalid')
  if (original && original.organizationId !== parsed.data.organizationId) return failure('forbidden')
  const value = parsed.data
  const fields = {
    name: value.name, contact_person: value.contactPerson, phone: value.phone, email: value.email, address: value.address,
    tax_office: value.taxOffice, tax_number: value.taxNumber, notes: value.notes,
  }
  try {
    const query = original
      ? client.from('firms').update(fields).eq('id', original.id).eq('revision', original.revision)
      : client.from('firms').insert({ ...fields, organization_id: value.organizationId })
    const { data, error } = await query.select(columns)
    if (error) return failure(classify(error))
    if (!data || data.length === 0) return failure(original ? 'conflict' : 'unavailable')
    if (data.length !== 1) return failure('unavailable')
    const firm = rowSchema.safeParse(data[0])
    if (!firm.success || firm.data.organizationId !== value.organizationId ||
      (original && firm.data.id !== original.id)) return failure('unavailable')
    return { ok: true, value: firm.data }
  } catch {
    return failure('unavailable')
  }
}

export async function deleteFirm(client: SupabaseClient, firm: FirmRecord): Promise<Result<null>> {
  try {
    const { data, error } = await client.from('firms').delete().eq('id', firm.id).eq('revision', firm.revision).select('id')
    if (error) return failure(classify(error))
    if (data?.length === 0) return failure('conflict')
    const deleted = z.array(z.object({ id: z.uuid() })).length(1).safeParse(data)
    return deleted.success && deleted.data[0]?.id === firm.id ? { ok: true, value: null } : failure('unavailable')
  } catch {
    return failure('unavailable')
  }
}
