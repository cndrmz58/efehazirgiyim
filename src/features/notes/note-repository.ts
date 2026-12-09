import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import type { Failure, Result } from '../payments/payment-repository'
import { noteInputSchema, noteRecordSchema, type NoteInput, type NoteRecord } from './note-model'

const columns = 'id, organization_id, title, description, created_by, author_email, created_at, updated_at, revision'
const rowSchema = z.object({
  id: z.uuid(), organization_id: z.uuid(), title: z.string(), description: z.string(),
  created_by: z.uuid(), author_email: z.string(), created_at: z.string(), updated_at: z.string(), revision: z.number(),
}).transform((row) => ({
  id: row.id, organizationId: row.organization_id, title: row.title, description: row.description,
  createdBy: row.created_by, authorEmail: row.author_email, createdAt: row.created_at, updatedAt: row.updated_at, revision: row.revision,
})).pipe(noteRecordSchema)
const organizationSchema = z.object({ id: z.uuid(), name: z.string() })
const membershipSchema = z.object({ organization_id: z.uuid() })

export type NotesWorkspace = {
  userId: string
  organizations: z.infer<typeof organizationSchema>[]
  notes: NoteRecord[]
}

const failure = (reason: Failure) => ({ ok: false, reason }) as const

function classify(error: { code?: string } | null): Failure {
  if (error?.code === '42501') return 'forbidden'
  if (error?.code && ['23502', '23503', '23514', '22P02'].includes(error.code)) return 'invalid'
  return 'unavailable'
}

export async function loadNotes(client: SupabaseClient): Promise<Result<NotesWorkspace>> {
  try {
    const { data: { session }, error } = await client.auth.getSession()
    if (error || !session) return failure('forbidden')
    const [organizations, memberships, records] = await Promise.all([
      client.from('organizations').select('id, name').order('name'),
      client.from('organization_memberships').select('organization_id').eq('user_id', session.user.id).eq('active', true),
      client.from('notes').select(columns, { count: 'exact' }).order('created_at', { ascending: false }).order('id'),
    ])
    const queryError = organizations.error ?? memberships.error ?? records.error
    if (queryError) return failure(classify(queryError))
    const parsedOrganizations = z.array(organizationSchema).safeParse(organizations.data)
    const parsedMemberships = z.array(membershipSchema).safeParse(memberships.data)
    const parsedNotes = z.array(rowSchema).safeParse(records.data)
    if (!parsedOrganizations.success || !parsedMemberships.success || !parsedNotes.success) return failure('unavailable')
    if (records.count !== parsedNotes.data.length) return failure('incomplete')
    const memberIds = new Set(parsedMemberships.data.map(({ organization_id }) => organization_id))
    const accessible = parsedOrganizations.data.filter(({ id }) => memberIds.has(id))
    if (parsedNotes.data.some((note) => !accessible.some(({ id }) => id === note.organizationId))) return failure('unavailable')
    return { ok: true, value: { userId: session.user.id, organizations: accessible, notes: parsedNotes.data } }
  } catch {
    return failure('unavailable')
  }
}

export async function saveNote(client: SupabaseClient, input: NoteInput, original?: NoteRecord): Promise<Result<NoteRecord>> {
  const parsed = noteInputSchema.safeParse(input)
  if (!parsed.success) return failure('invalid')
  if (original && original.organizationId !== parsed.data.organizationId) return failure('forbidden')
  const fields = { title: parsed.data.title, description: parsed.data.description }
  try {
    const query = original
      ? client.from('notes').update(fields).eq('id', original.id).eq('revision', original.revision)
      : client.from('notes').insert({ ...fields, organization_id: parsed.data.organizationId })
    const { data, error } = await query.select(columns)
    if (error) return failure(classify(error))
    if (!data || data.length === 0) return failure(original ? 'conflict' : 'unavailable')
    if (data.length !== 1) return failure('unavailable')
    const note = rowSchema.safeParse(data[0])
    if (!note.success || note.data.organizationId !== parsed.data.organizationId ||
      (original && (note.data.id !== original.id || note.data.createdBy !== original.createdBy))) return failure('unavailable')
    return { ok: true, value: note.data }
  } catch {
    return failure('unavailable')
  }
}

export async function deleteNote(client: SupabaseClient, note: NoteRecord): Promise<Result<null>> {
  try {
    const { data, error } = await client.from('notes').delete().eq('id', note.id).eq('revision', note.revision).select('id')
    if (error) return failure(classify(error))
    if (data?.length === 0) return failure('conflict')
    const deleted = z.array(z.object({ id: z.uuid() })).length(1).safeParse(data)
    return deleted.success && deleted.data[0]?.id === note.id ? { ok: true, value: null } : failure('unavailable')
  } catch {
    return failure('unavailable')
  }
}
