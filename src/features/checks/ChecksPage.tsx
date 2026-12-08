import { Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { EditorDialog } from '../../components/EditorDialog'
import { currencies } from '../../lib/currencies'
import { tr } from '../../locales/tr'
import { formatMoney, localIsoDate } from '../payments/payment-model'
import { checkStatuses, filterChecks, formatCheckAmount, summarizeChecks, type CheckRecord } from './check-model'

function displayDate(date: string) {
  return date ? <time dateTime={date}>{date.split('-').reverse().join('.')}</time> : '—'
}

export function ChecksPage({
  checks = null,
  loading = false,
  canEdit = false,
  canDelete = false,
  busy = false,
  editing = false,
  editor,
  notice,
  headerAction,
  onEditorCancel,
  onAdd,
  onEdit,
  onDelete,
}: {
  checks?: readonly CheckRecord[] | null
  loading?: boolean
  canEdit?: boolean
  canDelete?: boolean
  busy?: boolean
  editing?: boolean
  editor?: ReactNode
  notice?: ReactNode
  headerAction?: ReactNode
  onEditorCancel?: () => void
  onAdd?: () => void
  onEdit?: (id: string) => void
  onDelete?: (id: string) => void
}) {
  const text = tr.checks
  const [direction, setDirection] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [currency, setCurrency] = useState('')
  const [year, setYear] = useState('')
  const [month, setMonth] = useState('')
  const visibleChecks = checks === null ? [] : filterChecks(checks, { query, direction, status, currency, year, month })
  const summary = checks === null ? null : summarizeChecks(checks, localIsoDate())
  const years = [...new Set((checks ?? []).map(({ dueOn }) => dueOn.slice(0, 4)))].sort((left, right) => right.localeCompare(left))
  const filtersActive = Boolean(query.trim() || direction || status || currency || year || month)

  function clearFilters() {
    setQuery('')
    setDirection('')
    setStatus('')
    setCurrency('')
    setYear('')
    setMonth('')
  }

  return (
    <div className="checks-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">{text.eyebrow}</p>
          <h1>{tr.navigation.checks}</h1>
          <p className="page-description">{text.description}</p>
        </div>
        <div className="checks-header-actions">
          {headerAction}
          <button type="button" className="button-primary" disabled={!canEdit || busy || editing || checks === null} aria-describedby="checks-write-note" onClick={onAdd}>
            <Plus size={18} aria-hidden="true" /> {text.add}
          </button>
        </div>
      </header>
      {notice}
      {editor && <EditorDialog busy={busy} labelledBy="check-form-heading" onDismiss={() => onEditorCancel?.()}>{editor}</EditorDialog>}
      {loading ? <section className="settings-card"><p role="status">{text.loading}</p></section> : checks === null ? null : <>
        <section className="check-overview" aria-label={text.openChecks}>
          <div className="check-overview-counts">
            <article className="settings-card check-count-card">
              <span>{text.openChecks}</span>
              <strong>{summary?.openCount ?? 0}</strong>
            </article>
            <article className="settings-card check-count-card">
              <span>{text.overdue}</span>
              <strong className={summary && summary.overdueCount > 0 ? 'check-overdue' : undefined}>{summary?.overdueCount ?? 0}</strong>
            </article>
            <article className="settings-card check-count-card">
              <span>{text.upcoming}</span>
              <strong>{summary?.upcomingCount ?? 0}</strong>
            </article>
          </div>
          <div className="check-currency-grid">
            {summary?.currencies.map(({ code, label, count, amount }) => (
              <article className="settings-card check-currency-card" key={code} aria-label={`${label} ${text.openChecks}`}>
                <h2>{label}</h2>
                <strong>{formatMoney(amount, code)}</strong>
                <span>{count} {text.records}</span>
              </article>
            ))}
          </div>
        </section>

        <form className="checks-filters" role="search" aria-label={text.filterLabel} onSubmit={(event) => event.preventDefault()}>
          <div className="check-direction-tabs" role="group" aria-label={text.direction}>
            {[
              { value: '', label: text.tabs.all },
              { value: 'issued', label: text.tabs.issued },
              { value: 'received', label: text.tabs.received },
            ].map((tab) => <button key={tab.value} type="button" className="button-secondary" aria-pressed={direction === tab.value} onClick={() => setDirection(tab.value)}>{tab.label}</button>)}
          </div>
          <label className="search-field">
            <span className="sr-only">{text.searchLabel}</span>
            <Search size={18} aria-hidden="true" />
            <input type="search" placeholder={text.searchPlaceholder} value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <label className="filter-field">
            <span>{text.status}</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">{text.allStatuses}</option>
              {checkStatuses.map((value) => <option key={value} value={value}>{text.statuses[value]}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>{text.currency}</span>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              <option value="">{text.allCurrencies}</option>
              {currencies.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>{text.dueYear}</span>
            <select value={year} onChange={(event) => setYear(event.target.value)}>
              <option value="">{text.allYears}</option>
              {years.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>{text.dueMonth}</span>
            <select value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="">{text.allMonths}</option>
              {text.months.map((label, index) => {
                const value = String(index + 1).padStart(2, '0')
                return <option key={value} value={value}>{label}</option>
              })}
            </select>
          </label>
          {filtersActive && <button className="button-text filter-reset" type="button" onClick={clearFilters}>{text.clearFilters}</button>}
        </form>

        <section className="table-card check-list" aria-label={text.list}>
          <header className="table-card-heading">
            <h2>{text.list}</h2>
            <span className="record-count">{filtersActive ? `${visibleChecks.length} / ${checks.length}` : checks.length} {text.records}</span>
          </header>
          {visibleChecks.length > 0 && <p className="check-scroll-hint">Tüm çek bilgileri ve işlemler için tabloyu yatay kaydırın.</p>}
          <div className="table-scroll" role="region" aria-label={text.tableRegion} tabIndex={0}>
            <table className="checks-table">
              <thead><tr>
                <th scope="col">{text.direction}</th>
                <th scope="col">{text.counterparty}</th>
                <th scope="col">{text.checkNumber}</th>
                <th scope="col">{text.bank}</th>
                <th scope="col" className="amount-heading">{text.amount}</th>
                <th scope="col">{text.date}</th>
                <th scope="col">{text.handoverDate}</th>
                <th scope="col">{text.due}</th>
                <th scope="col">{text.status}</th>
                {(canEdit || canDelete) && <th scope="col">{text.actions}</th>}
              </tr></thead>
              <tbody>
                {visibleChecks.map((check) => <tr className="payment-row" key={check.id}>
                  <td>{text.directions[check.direction]}</td>
                  <td><strong>{check.counterparty}</strong>{check.notes && <span className="field-help check-notes">{check.notes}</span>}</td>
                  <td>{check.checkNumber}</td>
                  <td>{check.bankName || '—'}</td>
                  <td className="amount-cell">{formatCheckAmount(check.amount, check.currency)}</td>
                  <td>{displayDate(check.checkDate)}</td>
                  <td>{displayDate(check.handoverOn)}</td>
                  <td>{displayDate(check.dueOn)}</td>
                  <td><span className={`check-status check-status-${check.status}`}>{text.statuses[check.status]}</span></td>
                  {(canEdit || canDelete) && <td><div className="cashbook-row-actions">
                    {canEdit && <button type="button" className="cashbook-row-action" disabled={busy || editing} aria-label={`${text.edit}: ${check.checkNumber}`} title={text.edit} onClick={() => onEdit?.(check.id)}><Pencil size={16} aria-hidden="true" /></button>}
                    {canDelete && <button type="button" className="cashbook-row-action cashbook-row-delete" disabled={busy || editing} aria-label={`${text.remove}: ${check.checkNumber}`} title={text.remove} onClick={() => onDelete?.(check.id)}><Trash2 size={16} aria-hidden="true" /></button>}
                  </div></td>}
                </tr>)}
                {visibleChecks.length === 0 && <tr><td colSpan={canEdit || canDelete ? 10 : 9}>
                  <div className="empty-state">
                    <h3>{checks.length > 0 || filtersActive ? text.noFilteredChecks : text.noChecks}</h3>
                    <p>{checks.length > 0 || filtersActive ? text.clearFilters : canEdit ? text.emptyDescription : text.noWriteAccess}</p>
                  </div>
                </td></tr>}
              </tbody>
            </table>
          </div>
          <footer className="table-footer">
            <span>{text.noWriteAccess}</span>
            <span>{text.noDeleteAccess}</span>
            <span>Kur dönüşümü yapılmaz.</span>
          </footer>
        </section>
        <p className="entry-help" id="checks-write-note">{canEdit ? text.formDescription : text.noWriteAccess}</p>
      </>}
    </div>
  )
}
