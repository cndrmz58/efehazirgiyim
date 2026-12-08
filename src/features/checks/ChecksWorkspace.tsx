import type { SupabaseClient } from '@supabase/supabase-js'
import { RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { tr } from '../../locales/tr'
import type { Failure } from '../payments/payment-repository'
import { CheckForm } from './CheckForm'
import { ChecksPage } from './ChecksPage'
import { checkInputSchema, type CheckInput, type CheckRecord } from './check-model'
import { deleteCheck, loadChecks, saveCheck, type ChecksWorkspace as Workspace } from './check-repository'

type State = { status: 'loading' | 'ready' | 'error'; workspace: Workspace | null; error: string | null }
type Editor = { original: CheckRecord | null; organizationId: string }

export function ChecksWorkspace({ client }: { client: SupabaseClient | null }) {
  const text = tr.checks
  const [state, setState] = useState<State>({ status: 'loading', workspace: null, error: null })
  const [reloadKey, setReloadKey] = useState(0)
  const [organizationId, setOrganizationId] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const generation = useRef(0)
  const acting = useRef(false)
  const userId = useRef<string | null>(null)

  function reload() {
    generation.current += 1
    setState({ status: 'loading', workspace: null, error: null })
    setReloadKey((key) => key + 1)
  }

  useEffect(() => {
    if (!client) return
    const request = ++generation.current
    void loadChecks(client).then((result) => {
      if (request !== generation.current) return
      if (result.ok) {
        userId.current = result.value.userId
        setState({ status: 'ready', workspace: result.value, error: null })
      } else {
        setState({ status: 'error', workspace: null, error: text.failures[result.reason] })
      }
    })
    return () => { generation.current += 1 }
  }, [client, reloadKey, text])

  useEffect(() => {
    if (!client) return
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT' || (session && session.user.id !== userId.current)) {
        generation.current += 1
        userId.current = session?.user.id ?? null
        setState({ status: 'loading', workspace: null, error: null })
        setOrganizationId('')
        setEditor(null)
        setActionError(null)
        setFeedback('')
        setReloadKey((key) => key + 1)
      }
    })
    return () => subscription.unsubscribe()
  }, [client])

  const organizations = state.workspace?.organizations ?? []
  const organization = organizations.find(({ id }) => id === organizationId) ?? organizations[0]
  const records = state.status === 'ready' && organization
    ? state.workspace?.checks.filter((check) => check.organizationId === organization.id) ?? null
    : null
  const locked = busy || state.status !== 'ready'

  function fail(reason: Failure) {
    setActionError(text.failures[reason])
    setFeedback('')
    if (reason === 'conflict' || reason === 'forbidden') reload()
  }

  async function save(input: CheckInput) {
    if (acting.current) return
    if (!client || state.status !== 'ready' || !organization?.canEdit) return fail('forbidden')
    const parsed = checkInputSchema.safeParse(input)
    if (!parsed.success) return fail('invalid')
    if (parsed.data.organizationId !== organization.id ||
      (editor?.original && editor.original.organizationId !== organization.id)) return fail('forbidden')
    acting.current = true
    setBusy(true)
    setFeedback('')
    const request = generation.current
    const result = await saveCheck(client, parsed.data, editor?.original ?? undefined)
    acting.current = false
    setBusy(false)
    if (request !== generation.current) return
    if (!result.ok) return fail(result.reason)
    setEditor(null)
    setActionError(null)
    setFeedback(text.saved)
    reload()
  }

  async function remove(id: string) {
    if (acting.current) return
    if (!client || !organization?.canDelete) return fail('forbidden')
    const target = records?.find((check) => check.id === id)
    if (!target) return fail('conflict')
    if (!window.confirm(`${text.confirmDelete} (${target.checkNumber})`)) return
    acting.current = true
    setBusy(true)
    setFeedback('')
    const request = generation.current
    const result = await deleteCheck(client, target)
    acting.current = false
    setBusy(false)
    if (request !== generation.current) return
    if (!result.ok) return fail(result.reason)
    setActionError(null)
    setFeedback(text.deleted)
    reload()
  }

  return <ChecksPage
    checks={records}
    loading={Boolean(client) && state.status === 'loading'}
    canEdit={Boolean(organization?.canEdit)}
    canDelete={Boolean(organization?.canDelete)}
    busy={busy}
    editing={editor !== null}
    headerAction={<button className="button-secondary" type="button" disabled={!client || busy || state.status === 'loading'} onClick={reload}><RefreshCw size={16} aria-hidden="true" />{text.reload}</button>}
    onAdd={() => {
      if (organization?.canEdit) {
        setFeedback('')
        setActionError(null)
        setEditor({ original: null, organizationId: organization.id })
      }
    }}
    onEdit={(id) => {
      const original = records?.find((check) => check.id === id)
      if (original && organization?.canEdit) {
        setFeedback('')
        setActionError(null)
        setEditor({ original, organizationId: organization.id })
      }
    }}
    onDelete={(id) => { void remove(id) }}
    onEditorCancel={() => { setEditor(null); setActionError(null) }}
    editor={editor && <CheckForm
      key={`${editor.original?.id ?? 'new'}-${editor.organizationId}`}
      original={editor.original}
      organizations={organizations}
      organizationId={editor.organizationId}
      busy={locked || !organization?.canEdit}
      error={actionError}
      onSave={(input) => { void save(input) }}
      onCancel={() => { setEditor(null); setActionError(null) }}
    />}
    notice={<>
      {organizations.length > 1 && <div className="checks-organization-select">
        <label className="filter-field">{text.organization}
          <select value={organization?.id ?? ''} disabled={busy || editor !== null} onChange={(event) => {
            setOrganizationId(event.target.value)
            setFeedback('')
            setActionError(null)
          }}>{organizations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
        </label>
      </div>}
      {!client && <p role="status">{text.unconfigured}</p>}
      {state.status === 'ready' && !organization && <p role="alert">{text.noAccess}</p>}
      {(state.error || (editor === null && actionError)) && <p className="form-error" role="alert">{state.error ?? actionError}</p>}
      {feedback && <p role="status" className="action-feedback">{feedback}</p>}
    </>}
  />
}
