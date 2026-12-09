import type { SupabaseClient } from '@supabase/supabase-js'
import { Pencil, Plus, RefreshCw, StickyNote, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { EditorDialog } from '../../components/EditorDialog'
import { tr } from '../../locales/tr'
import type { Failure } from '../payments/payment-repository'
import { NoteForm } from './NoteForm'
import type { NoteInput, NoteRecord } from './note-model'
import { deleteNote, loadNotes, saveNote, type NotesWorkspace } from './note-repository'

type State = { client: SupabaseClient; workspace: NotesWorkspace | null; error: string | null }
type Editor = { organizationId: string; original: NoteRecord | null }
const dateFormat = new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })

export function NotesPage({ client }: { client: SupabaseClient | null }) {
  const text = tr.notes
  const [state, setState] = useState<State | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [organizationId, setOrganizationId] = useState('')
  const [editor, setEditor] = useState<Editor | null>(null)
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
  const notes = workspace?.notes.filter((note) => note.organizationId === organization?.id) ?? []

  function reload() {
    generation.current += 1
    setState(null)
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
        setEditor(null)
        setActionError(null)
        setFeedback('')
        acting.current = false
        setBusy(false)
        if (event !== 'SIGNED_OUT') setReloadKey((key) => key + 1)
      }
      userId.current = nextUser
    })
    return () => {
      userId.current = null
      subscription.unsubscribe()
    }
  }, [client])

  useEffect(() => {
    if (!client) return
    const request = ++generation.current
    void loadNotes(client).then((result) => {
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

  async function save(input: NoteInput) {
    if (acting.current) return
    if (!client || !workspace || !editor || !organization || input.organizationId !== organization.id ||
      editor.organizationId !== organization.id || (editor.original && editor.original.createdBy !== workspace.userId)) return fail('forbidden')
    acting.current = true
    setBusy(true)
    setFeedback('')
    const request = generation.current
    const result = await saveNote(client, input, editor.original ?? undefined)
    if (request !== generation.current) return
    acting.current = false
    setBusy(false)
    if (!result.ok) return fail(result.reason)
    closeEditor()
    setFeedback(text.saved)
    reload()
  }

  async function remove(note: NoteRecord) {
    if (acting.current) return
    if (!client || !workspace || note.createdBy !== workspace.userId || note.organizationId !== organization?.id) return fail('forbidden')
    if (!window.confirm(text.confirmDelete)) return
    acting.current = true
    setBusy(true)
    setFeedback('')
    const request = generation.current
    const result = await deleteNote(client, note)
    if (request !== generation.current) return
    acting.current = false
    setBusy(false)
    if (!result.ok) return fail(result.reason)
    setActionError(null)
    setFeedback(text.deleted)
    reload()
  }

  return <div className="notes-page">
    <header className="page-heading">
      <div><p className="eyebrow">{text.eyebrow}</p><h1>{tr.navigation.notes}</h1><p className="page-description">{text.description}</p></div>
      <div className="notes-header-actions">
        <button className="button-secondary" type="button" disabled={!client || busy || loading || editor !== null} onClick={reload}><RefreshCw size={16} aria-hidden="true" />{text.reload}</button>
        <button className="button-primary" type="button" disabled={!organization || busy || loading || editor !== null} onClick={() => {
          if (!organization) return
          setActionError(null)
          setFeedback('')
          setEditor({ organizationId: organization.id, original: null })
        }}><Plus size={18} aria-hidden="true" />{text.add}</button>
      </div>
    </header>
    {organizations.length > 1 && <label className="form-field notes-organization">{text.organization}
      <select value={organizationId} disabled={busy || editor !== null} onChange={(event) => {
        setOrganizationId(event.target.value)
        setActionError(null)
        setFeedback('')
      }}><option value="">{text.chooseOrganization}</option>{organizations.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}</select>
    </label>}
    {!client && <p role="status">{text.unconfigured}</p>}
    {loading && <p role="status">{text.loading}</p>}
    {loadError && <p className="form-error" role="alert">{loadError}</p>}
    {actionError && !editor && <p className="form-error" role="alert">{actionError}</p>}
    {feedback && <p role="status">{feedback}</p>}
    {workspace && organizations.length === 0 && <p role="alert">{text.noAccess}</p>}
    {workspace && organizations.length > 1 && !organization && <p role="status">{text.chooseOrganization}</p>}
    {organization && <section aria-label={text.board}>
      {notes.length === 0 ? <div className="settings-card empty-state"><StickyNote className="empty-icon" aria-hidden="true" /><h2>{text.emptyTitle}</h2><p>{text.emptyDescription}</p></div>
        : <ul className="notes-board">{notes.map((note) => <li key={note.id}>
          <article className="note-card" aria-labelledby={`note-${note.id}`}>
            <h2 id={`note-${note.id}`}>{note.title}</h2>
            <p className="note-body">{note.description}</p>
            <footer>
              <p>{text.author}: <strong>{note.authorEmail}</strong></p>
              <p>{text.created}: <time dateTime={note.createdAt}>{dateFormat.format(new Date(note.createdAt))}</time></p>
              {note.revision > 1 && <p>{text.updated}: <time dateTime={note.updatedAt}>{dateFormat.format(new Date(note.updatedAt))}</time></p>}
              {note.createdBy === workspace?.userId && <div className="notes-card-actions">
                <button className="button-secondary" type="button" disabled={busy || editor !== null} aria-label={`${text.edit}: ${note.title}`} onClick={() => {
                  setActionError(null)
                  setFeedback('')
                  setEditor({ organizationId: note.organizationId, original: note })
                }}><Pencil size={15} aria-hidden="true" />{text.edit}</button>
                <button className="button-secondary" type="button" disabled={busy || editor !== null} aria-label={`${text.remove}: ${note.title}`} onClick={() => { void remove(note) }}><Trash2 size={15} aria-hidden="true" />{text.remove}</button>
              </div>}
            </footer>
          </article>
        </li>)}</ul>}
    </section>}
    {editor && <EditorDialog busy={busy} labelledBy="note-form-heading" onDismiss={closeEditor}>
      <NoteForm original={editor.original} organizationId={editor.organizationId} busy={busy} unavailable={!workspace || !organization}
        error={actionError ?? loadError} onSave={(input) => { void save(input) }} onCancel={closeEditor} />
    </EditorDialog>}
  </div>
}
