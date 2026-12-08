import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { z } from 'zod'
import { currencies, defaultCurrency } from '../../lib/currencies'
import { tr } from '../../locales/tr'
import { TurkishDateInput } from '../payments/TurkishDateInput'
import { checkInputSchema, checkStatuses, type CheckDirection, type CheckInput, type CheckRecord, type CheckStatus } from './check-model'
import type { ChecksOrganization } from './check-repository'

type FormValues = {
  organizationId: string
  direction: CheckDirection
  counterparty: string
  checkNumber: string
  bankName: string
  amount: string
  currency: string
  checkDate: string
  handoverOn: string
  dueOn: string
  completedOn: string
  status: CheckStatus
  notes: string
}
type FormErrors = Partial<Record<keyof FormValues, string[]>>

function defaultStatus(direction: CheckDirection): CheckStatus {
  return direction === 'issued' ? 'preparing' : 'portfolio'
}

function isCompleteStatus(status: CheckStatus) {
  return status === 'paid' || status === 'collected'
}

export function CheckForm({ original, organizations, organizationId, busy, error: actionError, onSave, onCancel }: {
  original: CheckRecord | null
  organizations: readonly ChecksOrganization[]
  organizationId: string
  busy: boolean
  error?: string | null
  onSave: (input: CheckInput) => void
  onCancel: () => void
}) {
  const choices = original
    ? organizations.filter(({ id }) => id === original.organizationId)
    : organizations.filter(({ canEdit }) => canEdit)
  const [values, setValues] = useState<FormValues>(original ? {
    organizationId: original.organizationId,
    direction: original.direction,
    counterparty: original.counterparty,
    checkNumber: original.checkNumber,
    bankName: original.bankName,
    amount: original.amount,
    currency: original.currency,
    checkDate: original.checkDate,
    handoverOn: original.handoverOn,
    dueOn: original.dueOn,
    completedOn: original.completedOn,
    status: original.status,
    notes: original.notes,
  } : {
    organizationId,
    direction: 'issued',
    counterparty: '',
    checkNumber: '',
    bankName: '',
    amount: '',
    currency: defaultCurrency,
    checkDate: '',
    handoverOn: '',
    dueOn: '',
    completedOn: '',
    status: defaultStatus('issued'),
    notes: '',
  })
  const [errors, setErrors] = useState<FormErrors>({})
  const firstInput = useRef<HTMLInputElement>(null)
  useEffect(() => { firstInput.current?.focus() }, [])

  function changeField(name: keyof FormValues, value: string) {
    setValues((current) => {
      if (name === 'direction') {
        const direction: CheckDirection = value === 'received' ? 'received' : 'issued'
        return { ...current, direction, status: defaultStatus(direction), completedOn: '' }
      }
      if (name === 'status') {
        const status = checkStatuses.find((candidate) => candidate === value)
        if (!status) return current
        return { ...current, status, completedOn: isCompleteStatus(status) ? current.completedOn : '' }
      }
      switch (name) {
        case 'organizationId': return { ...current, organizationId: value }
        case 'counterparty': return { ...current, counterparty: value }
        case 'checkNumber': return { ...current, checkNumber: value }
        case 'bankName': return { ...current, bankName: value }
        case 'amount': return { ...current, amount: value }
        case 'currency': return { ...current, currency: value }
        case 'checkDate': return { ...current, checkDate: value }
        case 'handoverOn': return { ...current, handoverOn: value }
        case 'dueOn': return { ...current, dueOn: value }
        case 'completedOn': return { ...current, completedOn: value }
        case 'notes': return { ...current, notes: value }
        default: return current
      }
    })
  }

  function field(name: keyof FormValues) {
    return {
      id: `check-${name}`,
      name,
      value: values[name],
      'aria-invalid': Boolean(errors[name]),
      'aria-describedby': errors[name] ? `check-${name}-error` : undefined,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
        changeField(name, event.target.value)
      },
    }
  }

  function dateField(name: 'checkDate' | 'handoverOn' | 'dueOn' | 'completedOn', label: string, required = false, disabled = false) {
    return <label className="form-field">{label}
      <TurkishDateInput
        id={`check-${name}`}
        name={name}
        label={label}
        value={values[name]}
        required={required}
        disabled={disabled}
        aria-invalid={Boolean(errors[name])}
        {...(errors[name] ? { 'aria-describedby': `check-${name}-error` } : {})}
        onChange={(value) => changeField(name, value)}
      />
      {errors[name] && <span className="form-error" id={`check-${name}-error`}>{errors[name]?.[0]}</span>}
    </label>
  }

  function error(name: keyof FormValues) {
    return errors[name] && <span className="form-error" id={`check-${name}-error`}>{errors[name]?.[0]}</span>
  }

  const availableStatuses = values.direction === 'issued'
    ? checkStatuses.filter((status) => ['preparing', 'issued', 'paid', 'returned', 'cancelled'].includes(status))
    : checkStatuses.filter((status) => ['portfolio', 'deposited', 'collected', 'endorsed', 'dishonored', 'returned'].includes(status))

  return (
    <section className="settings-card check-editor" aria-labelledby="check-form-heading">
      <h2 id="check-form-heading">{original ? tr.checks.editTitle : tr.checks.addTitle}</h2>
      <p className="page-description">{tr.checks.formDescription}</p>
      {actionError && <p className="form-error" role="alert">{actionError}</p>}
      <form aria-label={tr.checks.form} aria-busy={busy} noValidate onSubmit={(event) => {
        event.preventDefault()
        const parsed = checkInputSchema.safeParse(values)
        if (!parsed.success) {
          setErrors(z.flattenError(parsed.error).fieldErrors)
          return
        }
        setErrors({})
        onSave(parsed.data)
      }}>
        {Object.keys(errors).length > 0 && <p role="alert" className="form-error">{tr.checks.validationError}</p>}
        <div className="payment-form-grid">
          {!original && choices.length > 1 && <label className="form-field form-wide" htmlFor="check-organizationId">{tr.checks.organization}
            <select {...field('organizationId')} required>
              <option value="">{tr.checks.selectOrganization}</option>
              {choices.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
            {error('organizationId')}
          </label>}
          <label className="form-field" htmlFor="check-direction">{tr.checks.direction}
            <select {...field('direction')}>
              <option value="issued">{tr.checks.directions.issued}</option>
              <option value="received">{tr.checks.directions.received}</option>
            </select>
            {error('direction')}
          </label>
          <label className="form-field" htmlFor="check-status">{tr.checks.status}
            <select {...field('status')}>
              {availableStatuses.map((status) => <option key={status} value={status}>{tr.checks.statuses[status]}</option>)}
            </select>
            {error('status')}
          </label>
          <label className="form-field" htmlFor="check-counterparty">{tr.checks.counterparty}
            <input ref={firstInput} {...field('counterparty')} maxLength={200} required />
            {error('counterparty')}
          </label>
          <label className="form-field" htmlFor="check-checkNumber">{tr.checks.checkNumber}
            <input {...field('checkNumber')} maxLength={100} required />
            {error('checkNumber')}
          </label>
          <label className="form-field" htmlFor="check-bankName">{tr.checks.bank}
            <input {...field('bankName')} maxLength={100} />
            {error('bankName')}
          </label>
          <label className="form-field" htmlFor="check-amount">{tr.checks.amount}
            <input {...field('amount')} inputMode="decimal" placeholder="Örn. 1250,50" required />
            <span className="field-help">{tr.checks.amountHelp}</span>
            {error('amount')}
          </label>
          <label className="form-field" htmlFor="check-currency">{tr.checks.currency}
            <select {...field('currency')}>{currencies.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}</select>
            {error('currency')}
          </label>
          {dateField('checkDate', tr.checks.checkDate, true)}
          {dateField('dueOn', tr.checks.dueDate, true)}
          {dateField('handoverOn', values.direction === 'issued' ? tr.checks.issuedOn : tr.checks.receivedOn)}
          {dateField('completedOn', tr.checks.completedOn, isCompleteStatus(values.status), !isCompleteStatus(values.status))}
          <label className="form-field form-wide" htmlFor="check-notes">{tr.checks.notes}
            <textarea {...field('notes')} maxLength={2000} rows={3} />
            {error('notes')}
          </label>
        </div>
        <div className="form-actions">
          <button type="submit" className="button-primary" disabled={busy}>{busy ? tr.checks.saving : original ? tr.checks.saveChanges : tr.checks.save}</button>
          <button type="button" className="button-secondary" disabled={busy} onClick={onCancel}>{tr.checks.cancel}</button>
        </div>
      </form>
    </section>
  )
}
