import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { z } from 'zod'
import { tr } from '../../locales/tr'
import { firmFieldLimits, firmFields, firmInputSchema, type FirmInput, type FirmRecord } from './firm-model'

export function FirmForm({ original, organizationId, busy, unavailable, error, onSave, onCancel }: {
  original: FirmRecord | null
  organizationId: string
  busy: boolean
  unavailable: boolean
  error: string | null
  onSave: (input: FirmInput) => void
  onCancel: () => void
}) {
  const text = tr.firms
  const [values, setValues] = useState({
    name: original?.name ?? '', contactPerson: original?.contactPerson ?? '', phone: original?.phone ?? '', email: original?.email ?? '',
    address: original?.address ?? '', taxOffice: original?.taxOffice ?? '', taxNumber: original?.taxNumber ?? '', notes: original?.notes ?? '',
  })
  const [errors, setErrors] = useState<Partial<Record<keyof FirmInput, string[]>>>({})
  const nameRef = useRef<HTMLInputElement>(null)
  useEffect(() => { nameRef.current?.focus() }, [])

  return <section className="settings-card firm-editor">
    <h2 id="firm-form-heading">{original ? text.editTitle : text.addTitle}</h2>
    <p className="page-description">{text.optionalFields}</p>
    {error && <p className="form-error" role="alert">{error}</p>}
    <form aria-label={text.form} aria-busy={busy} noValidate onSubmit={(event) => {
      event.preventDefault()
      const parsed = firmInputSchema.safeParse({ organizationId, ...values })
      if (!parsed.success) {
        setErrors(z.flattenError(parsed.error).fieldErrors)
        return
      }
      setErrors({})
      onSave(parsed.data)
    }}>
      {Object.keys(errors).length > 0 && <p className="form-error" role="alert">{text.validationError}</p>}
      <div className="payment-form-grid">
        {firmFields.map(({ key, multiline }) => {
          const props = {
            id: `firm-${key}`, value: values[key], maxLength: firmFieldLimits[key], disabled: busy, required: key === 'name',
            'aria-invalid': Boolean(errors[key]), 'aria-describedby': errors[key] ? `firm-${key}-error` : undefined,
            onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((current) => ({ ...current, [key]: event.target.value })),
          }
          return <div key={key} className={`form-field${multiline ? ' form-wide' : ''}`}>
            <label htmlFor={`firm-${key}`}>{text[key]}</label>
            {multiline ? <textarea {...props} rows={3} /> : <input {...props} ref={key === 'name' ? nameRef : undefined} type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} />}
            {errors[key] && <span className="form-error" id={`firm-${key}-error`}>{errors[key]?.[0]}</span>}
          </div>
        })}
      </div>
      <div className="form-actions">
        <button type="submit" className="button-primary" disabled={busy || unavailable}>{busy ? text.saving : text.save}</button>
        <button type="button" className="button-secondary" disabled={busy} onClick={onCancel}>{text.cancel}</button>
      </div>
    </form>
  </section>
}
