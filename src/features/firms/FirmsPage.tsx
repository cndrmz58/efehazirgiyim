import type { SupabaseClient } from '@supabase/supabase-js'
import { Building2, Pencil, Plus, RefreshCw, Search, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { EditorDialog } from '../../components/EditorDialog'
import { tr } from '../../locales/tr'
import type { Failure } from '../payments/payment-repository'
import { FirmForm } from './FirmForm'
import { filterFirms, firmFields, type FirmInput, type FirmRecord } from './firm-model'
import { deleteFirm, loadFirms, saveFirm, type FirmsWorkspace } from './firm-repository'

type State = { client: SupabaseClient; workspace: FirmsWorkspace | null; error: string | null }
type Editor = { organizationId: string; original: FirmRecord | null }

export function FirmsPage({ client }: { client: SupabaseClient | null }) {
  const text = tr.firms
  const [state, setState] = useState<State | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [organizationId, setOrganizationId] = useState('')
  const [query, setQuery] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  const generation = useRef(0)
  const userId = useRef<string | null>(null)
  const acting = useRef(false)
  const workspace = state?.client === client ? state.workspace : null
  const loadError = state?.client === client ? state.error : null
  const loading = Boolean(client) && !workspace && !loadError
  const organizations = workspace?.organizations ?? []
  const organization = organizations.find(({ id }) => id === organizationId)
    ?? (organizations.length === 1 ? organizations[0] : undefined)
  const firms = workspace?.firms.filter((firm) => firm.organizationId === organization?.id) ?? []
  const visible = filterFirms(firms, query)
  const detail = firms.find(({ id }) => id === detailId)

  function reload() {
    generation.current += 1
    setState(null)
    setDetailId(null)
    setReloadKey((key) => key + 1)
  }

  useEffect(() => {
    if (!client) return
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user.id ?? null
      if (event === 'SIGNED_OUT' || (session && nextUser !== userId.current &&
        (userId.current !== null || event === 'SIGNED_IN'))) {
        generation.current += 1
        setState(null)
        setOrganizationId('')
        setQuery('')
        setEditor(null)
        setDetailId(null)
        setActionError(null)
        setFeedback('')
        acting.current = false
        setBusy(false)
        if (event !== 'SIGNED_OUT') setReloadKey((key) => key + 1)
      }
      userId.current = nextUser
    })
    return () => { userId.current = null; subscription.unsubscribe() }
  }, [client])

  useEffect(() => {
    if (!client) return
    const request = ++generation.current
    void loadFirms(client).then((result) => {
      if (request !== generation.current) return
      if (result.ok) {
        userId.current = result.value.userId
        setState({ client, workspace: result.value, error: null })
      } else {
        setState({ client, workspace: null, error: text.failures[result.reason] })
      }
    })
    return () => { generation.current += 1 }
  }, [client, reloadKey, text])

  function fail(reason: Failure) {
    setActionError(text.failures[reason])
    setFeedback('')
    if (reason === 'conflict' || reason === 'forbidden') reload()
  }

  function closeEditor() {
    setEditor(null)
    setActionError(null)
  }

  async function save(input: FirmInput) {
    if (acting.current) return
    if (!client || !workspace || !editor || !organization?.canEdit || input.organizationId !== organization.id ||
      editor.organizationId !== organization.id || (editor.original && editor.original.organizationId !== organization.id)) return fail('forbidden')
    acting.current = true
    setBusy(true)
    setFeedback('')
    const request = generation.current
    const result = await saveFirm(client, input, editor.original ?? undefined)
    if (request !== generation.current) return
    acting.current = false
    setBusy(false)
    if (!result.ok) return fail(result.reason)
    closeEditor()
    setQuery('')
    setFeedback(text.saved)
    reload()
  }

  async function remove(firm: FirmRecord) {
    if (acting.current) return
    if (!client || !workspace || !organization?.canDelete || firm.organizationId !== organization.id) return fail('forbidden')
    if (!window.confirm(`${text.confirmDelete}\n${firm.name}`)) return
    acting.current = true
    setBusy(true)
    setFeedback('')
    const request = generation.current
    const result = await deleteFirm(client, firm)
    if (request !== generation.current) return
    acting.current = false
    setBusy(false)
    if (!result.ok) return fail(result.reason)
    setActionError(null)
    setFeedback(text.deleted)
    reload()
  }

  return <div className="firms-page">
    <header className="page-heading">
      <div><p className="eyebrow">{text.eyebrow}</p><h1>{tr.navigation.firms}</h1><p className="page-description">{text.description}</p></div>
      <div className="firm-header-actions">
        <button className="button-secondary" type="button" disabled={!client || busy || loading || editor !== null} onClick={reload}><RefreshCw size={16} aria-hidden="true" />{text.reload}</button>
        <button className="button-primary firm-add-button" type="button" aria-describedby="firm-permission-note"
          disabled={!organization?.canEdit || busy || loading || editor !== null} onClick={() => {
            if (!organization?.canEdit) return
            setActionError(null); setFeedback(''); setEditor({ organizationId: organization.id, original: null })
          }}><Plus size={17} aria-hidden="true" />{text.add}</button>
      </div>
    </header>
    {organizations.length > 1 && <label className="form-field firm-organization">{text.organization}
      <select value={organizationId} disabled={busy || editor !== null} onChange={(event) => {
        setOrganizationId(event.target.value); setQuery(''); setDetailId(null); setActionError(null); setFeedback('')
      }}><option value="">{text.chooseOrganization}</option>{organizations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
    </label>}
    {!client && <p role="status">{text.unconfigured}</p>}
    {loading && <p role="status">{text.loading}</p>}
    {loadError && <p className="form-error" role="alert">{loadError}</p>}
    {actionError && !editor && <p className="form-error" role="alert">{actionError}</p>}
    {feedback && <p role="status">{feedback}</p>}
    {workspace && organizations.length === 0 && <p role="alert">{text.noAccess}</p>}
    {workspace && organizations.length > 1 && !organization && <p role="status">{text.chooseOrganization}</p>}
    {organization && <>
      <form className="firm-search" role="search" aria-label={text.search} onSubmit={(event) => event.preventDefault()}>
        <label className="search-field"><span className="sr-only">{text.search}</span><Search size={18} aria-hidden="true" />
          <input type="search" value={query} placeholder={text.searchPlaceholder} onChange={(event) => setQuery(event.target.value)} />
        </label>
        {query && <button className="button-text" type="button" onClick={() => setQuery('')}>{text.clearSearch}</button>}
      </form>
      <section className="table-card firm-directory" aria-labelledby="firm-list-heading">
        <header className="table-card-heading"><h2 id="firm-list-heading">{text.list}</h2><span className="record-count">{visible.length}{query.trim() ? ` / ${firms.length}` : ''} {text.records}</span></header>
        <div className="table-scroll" role="region" aria-label={text.tableRegion} tabIndex={0}>
          <table aria-label={text.list}>
            <thead><tr><th>{text.name}</th><th>{text.contactPerson}</th><th>{text.email}</th><th>{text.phone}</th><th>{text.notes}</th><th>{text.actions}</th></tr></thead>
            <tbody>{visible.map((firm) => <tr key={firm.id}>
              <td><strong>{firm.name}</strong></td><td>{firm.contactPerson || '—'}</td><td>{firm.email || '—'}</td><td>{firm.phone || '—'}</td><td>{firm.notes || '—'}</td>
              <td><div className="firm-row-actions">
                <button className="button-text" type="button" aria-label={`${text.details}: ${firm.name}`} onClick={() => setDetailId(firm.id)}>{text.details}</button>
                {organization.canEdit && <button className="cashbook-row-action" type="button" disabled={busy || editor !== null} aria-label={`${text.edit}: ${firm.name}`} onClick={() => {
                  setActionError(null); setFeedback(''); setEditor({ organizationId: organization.id, original: firm })
                }}><Pencil size={16} aria-hidden="true" /></button>}
                {organization.canDelete && <button className="cashbook-row-action cashbook-row-delete" type="button" disabled={busy || editor !== null} aria-label={`${text.remove}: ${firm.name}`} onClick={() => { void remove(firm) }}><Trash2 size={16} aria-hidden="true" /></button>}
              </div></td>
            </tr>)}
            {visible.length === 0 && <tr><td colSpan={6}><div className="firm-empty-state">
              <span className="firm-empty-icon"><Building2 size={24} aria-hidden="true" /></span>
              <h3>{query.trim() ? text.noResults : text.emptyTitle}</h3>
              <p>{query.trim() ? text.clearSearch : text.emptyDescription}</p>
            </div></td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </>}
    <p className="field-help firm-backend-note" id="firm-permission-note">{text.permissionNote}</p>
    {editor && <EditorDialog busy={busy} labelledBy="firm-form-heading" onDismiss={closeEditor}>
      <FirmForm original={editor.original} organizationId={editor.organizationId} busy={busy} unavailable={!organization?.canEdit}
        error={actionError ?? loadError} onSave={(input) => { void save(input) }} onCancel={closeEditor} />
    </EditorDialog>}
    {detail && <EditorDialog busy={false} labelledBy="firm-detail-heading" onDismiss={() => setDetailId(null)}>
      <section className="settings-card firm-detail">
        <h2 id="firm-detail-heading">{detail.name}</h2>
        <dl>{firmFields.filter(({ key }) => key !== 'name').map(({ key }) => <div key={key}><dt>{text[key]}</dt><dd>{detail[key] || '—'}</dd></div>)}</dl>
        <button className="button-secondary" type="button" onClick={() => setDetailId(null)}>{text.close}</button>
      </section>
    </EditorDialog>}
  </div>
}
