import { useEffect, useRef, useState } from 'react'
import { z } from 'zod'
import { tr } from '../../locales/tr'
import { noteInputSchema, type NoteInput, type NoteRecord } from './note-model'

export function NoteForm({ original, organizationId, busy, unavailable, error, onSave, onCancel }: {
  original: NoteRecord | null
  organizationId: string
  busy: boolean
  unavailable: boolean
  error: string | null
  onSave: (input: NoteInput) => void
  onCancel: () => void
}) {
  const text = tr.notes
  const [title, setTitle] = useState(original?.title ?? '')
  const [description, setDescription] = useState(original?.description ?? '')
  const [errors, setErrors] = useState<{ title?: string[]; description?: string[]; organizationId?: string[] }>({})
  const titleRef = useRef<HTMLInputElement>(null)
  useEffect(() => { titleRef.current?.focus() }, [])

  return <section className="settings-card note-editor">
    <h2 id="note-form-heading">{original ? text.editTitle : text.addTitle}</h2>
    <p className="page-description">{text.privacy}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <form aria-label={text.form} aria-busy={busy} noValidate onSubmit={(event) => {
      event.preventDefault()
      const parsed = noteInputSchema.safeParse({ organizationId, title, description })
      if (!parsed.success) {
        setErrors(z.flattenError(parsed.error).fieldErrors)
        return
      }
      setErrors({})
      onSave(parsed.data)
    }}>
      {Object.keys(errors).length > 0 && <p className="form-error" role="alert">{text.validationError}</p>}
      <div className="form-field"><label htmlFor="note-title">{text.title}</label>
        <input ref={titleRef} id="note-title" value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={200} disabled={busy}
          aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? 'note-title-error' : undefined} />
        {errors.title && <span className="form-error" id="note-title-error">{errors.title[0]}</span>}
      </div>
      <div className="form-field"><label htmlFor="note-description">{text.body}</label>
        <textarea id="note-description" value={description} onChange={(event) => setDescription(event.target.value)} required maxLength={10000} rows={8} disabled={busy}
          aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? 'note-description-error' : undefined} />
        {errors.description && <span className="form-error" id="note-description-error">{errors.description[0]}</span>}
      </div>
      <div className="form-actions">
        <button type="submit" className="button-primary" disabled={busy || unavailable}>{busy ? text.saving : text.save}</button>
        <button type="button" className="button-secondary" disabled={busy} onClick={onCancel}>{text.cancel}</button>
      </div>
    </form>
  </section>
}
