import { BookOpen, Pencil, Plus, Search, Trash2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { EditorDialog } from '../../components/EditorDialog'
import { PrintMenu } from '../../components/PrintMenu'
import { tr } from '../../locales/tr'
import { formatMoney, localIsoDate, toMinorUnits } from '../payments/payment-model'
import { cashbookEntryTypes, summarizeCashbookMonth, type CashbookEntry } from './cashbook-model'

type CashbookPeriod = { id: string; label: string }

function cashbookPeriod(id: string): CashbookPeriod {
  const [yearText, monthText] = id.split('-')
  const month = Number(monthText) - 1
  const year = Number(yearText)
  return {
    id,
    label: `${tr.cashbook.months[month] ?? ''} ${year}`,
  }
}

function cashbookPeriods(current: CashbookPeriod): CashbookPeriod[] {
  const firstSupportedMonth = 2026 * 12 + 10
  const [yearText, monthText] = current.id.split('-')
  const currentMonth = Number(yearText) * 12 + Number(monthText) - 1
  const firstMonth = Math.min(firstSupportedMonth, currentMonth)
  const lastMonth = Math.max(firstSupportedMonth + 13, currentMonth)

  return Array.from({ length: lastMonth - firstMonth + 1 }, (_, index) => {
    const monthIndex = firstMonth + index
    const year = Math.floor(monthIndex / 12)
    const month = String(monthIndex % 12 + 1).padStart(2, '0')
    return cashbookPeriod(`${year}-${month}`)
  })
}

export function CashbookPage({ entries = null, loading = false, canEdit = false, busy = false, editing = false, editor, notice, headerAction, onEditorCancel, onAdd, onEdit, onDelete }: {
  entries?: readonly CashbookEntry[] | null
  loading?: boolean
  canEdit?: boolean
  busy?: boolean
  editing?: boolean
  editor?: ReactNode
  notice?: ReactNode
  headerAction?: ReactNode
  onEditorCancel?: () => void
  onAdd?: (period: string) => void
  onEdit?: (id: string, period: string) => void
  onDelete?: (id: string) => void
}) {
  const text = tr.cashbook
  const currentPeriod = cashbookPeriod(localIsoDate().slice(0, 7))
  const [selectedPeriod, setSelectedPeriod] = useState(currentPeriod)
  const periods = cashbookPeriods(currentPeriod)
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [direction, setDirection] = useState('')
  const summary = entries === null ? null : summarizeCashbookMonth(entries, selectedPeriod.id)
  const normalizedQuery = query.trim().toLocaleLowerCase('tr-TR')
  const visibleRecords = summary?.records.filter((entry) => {
    const matchesQuery = !normalizedQuery || `${entry.description} ${entry.type}`.toLocaleLowerCase('tr-TR').includes(normalizedQuery)
    const matchesType = !type || entry.type === type
    const matchesDirection = !direction ||
      (direction === 'incoming' ? toMinorUnits(entry.incoming) > 0n : toMinorUnits(entry.outgoing) > 0n)
    return matchesQuery && matchesType && matchesDirection
  }) ?? []
  const filtersActive = Boolean(normalizedQuery || type || direction)
  let emptyTitle: string = text.unavailableTitle
  let emptyDescription: string = text.balanceUnavailable
  if (summary) {
    emptyTitle = filtersActive ? text.filteredEmptyTitle : text.emptyTitle
    emptyDescription = filtersActive ? text.filteredEmptyDescription : text.emptyDescription
  }

  function clearFilters() {
    setQuery('')
    setType('')
    setDirection('')
  }

  return (
    <div className="cashbook-page">
      <header className="page-heading">
        <h1>{tr.navigation.cashbook}</h1>
        <div className="cashbook-header-actions">
          {headerAction}
          <button type="button" className="button-primary cashbook-add-button" disabled={!canEdit || busy || editing} aria-describedby="cashbook-backend-note" onClick={() => onAdd?.(selectedPeriod.id)}>
            <Plus size={17} aria-hidden="true" />
            {text.add}
          </button>
          <PrintMenu />
        </div>
      </header>
      {notice}
      {editor && <EditorDialog busy={busy} labelledBy="cashbook-form-heading" onDismiss={() => onEditorCancel?.()}>{editor}</EditorDialog>}
      {loading ? <section className="settings-card"><p role="status">{text.loading}</p></section> : <>
      <section className="settings-card cashbook-balance" aria-label={text.balanceSummary} aria-live="polite">
        <div>
          <h2>{selectedPeriod.label} — {text.balance}</h2>
          <p className="field-help">{text.balanceRule}</p>
        </div>
        <dl>
          <div><dt>{text.incoming}</dt><dd className="cashbook-incoming-amount">{summary ? formatMoney(summary.incoming, 'TRY') : '—'}</dd></div>
          <div><dt>{text.outgoing}</dt><dd>{summary ? formatMoney(summary.outgoing, 'TRY') : '—'}</dd></div>
          <div className="cashbook-current-balance">
            <dt>{text.balance}</dt>
            <dd className={summary && summary.balance > 0n ? 'cashbook-balance-positive' : summary && summary.balance < 0n ? 'cashbook-balance-negative' : undefined}>
              {summary ? formatMoney(summary.balance, 'TRY') : '—'}
            </dd>
          </div>
        </dl>
        {!summary && <p className="field-help">{text.balanceUnavailable}</p>}
      </section>
      <form className="cashbook-filters" role="search" aria-label={text.filterLabel} onSubmit={(event) => event.preventDefault()}>
        <label className="search-field">
          <span className="sr-only">{text.searchLabel}</span>
          <Search size={18} aria-hidden="true" />
          <input type="search" placeholder={text.searchPlaceholder} value={query} disabled={entries === null} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <label className="filter-field">
          <span>{text.type}</span>
          <select value={type} disabled={entries === null} onChange={(event) => setType(event.target.value)}>
            <option value="">{text.allTypes}</option>
            {cashbookEntryTypes.map((entryType) => <option key={entryType} value={entryType}>{entryType}</option>)}
          </select>
        </label>
        <label className="filter-field">
          <span>{text.direction}</span>
          <select value={direction} disabled={entries === null} onChange={(event) => setDirection(event.target.value)}>
            <option value="">{text.allDirections}</option>
            <option value="incoming">{text.incomingOnly}</option>
            <option value="outgoing">{text.outgoingOnly}</option>
          </select>
        </label>
        {filtersActive && <button className="button-text filter-reset" type="button" onClick={clearFilters}>{text.clearFilters}</button>}
      </form>
      <section className="table-card cashbook" aria-labelledby="cashbook-list-heading">
        <header className="table-card-heading">
          <h2 id="cashbook-list-heading" aria-live="polite">{selectedPeriod.label} — {text.list}</h2>
          <span className="record-count" aria-live="polite">
            {filtersActive ? `${visibleRecords.length} / ${summary?.records.length ?? 0}` : summary?.records.length ?? 0} {text.records}
          </span>
        </header>
        <div className="table-scroll" role="region" aria-label={text.tableRegion} tabIndex={0}>
          <table aria-label={text.list}>
            <thead>
              <tr>
                <th scope="col">{text.date}</th>
                <th scope="col">{text.descriptionColumn}</th>
                <th scope="col">{text.type}</th>
                <th scope="col" className="amount-heading">{text.incoming}</th>
                <th scope="col" className="amount-heading">{text.outgoing}</th>
                {canEdit && <th scope="col" className="cashbook-actions-column">{text.actions}</th>}
              </tr>
            </thead>
            <tbody>
              {visibleRecords.length ? visibleRecords.map((entry) => (
                <tr className="payment-row" key={entry.id}>
                  <td><time dateTime={entry.date}>{entry.date.split('-').reverse().join('.')}</time></td>
                  <td>{entry.description}</td>
                  <td>{entry.type}</td>
                  <td className="amount-cell cashbook-incoming-amount">{formatMoney(toMinorUnits(entry.incoming), 'TRY')}</td>
                  <td className="amount-cell">{formatMoney(toMinorUnits(entry.outgoing), 'TRY')}</td>
                  {canEdit && <td className="cashbook-actions-column"><div className="cashbook-row-actions">
                    <button className="cashbook-row-action" type="button" disabled={busy || editing} aria-label={`${text.edit}: ${entry.description}`} title={text.edit} onClick={() => onEdit?.(entry.id, selectedPeriod.id)}><Pencil size={16} aria-hidden="true" /></button>
                    <button className="cashbook-row-action cashbook-row-delete" type="button" disabled={busy || editing} aria-label={`${text.remove}: ${entry.description}`} title={text.remove} onClick={() => onDelete?.(entry.id)}><Trash2 size={16} aria-hidden="true" /></button>
                  </div></td>}
                </tr>
              )) : <tr>
                <td colSpan={canEdit ? 6 : 5}>
                  <div className="empty-state">
                    <span className="empty-icon"><BookOpen size={24} aria-hidden="true" /></span>
                    <h3>{emptyTitle}</h3>
                    <p>{emptyDescription}</p>
                  </div>
                </td>
              </tr>}
            </tbody>
          </table>
        </div>
      </section>
      <p className="field-help cashbook-backend-note" id="cashbook-backend-note">{text.backendNote}</p>
      </>}
      <nav className="cashbook-month-bar" aria-label={text.monthNavigation}>
        {periods.map((period) => (
          <button
            key={period.id}
            type="button"
            className="cashbook-month"
            aria-pressed={selectedPeriod.id === period.id}
            disabled={busy || editing}
            onClick={() => setSelectedPeriod(period)}
          >
            {period.label}
          </button>
        ))}
      </nav>
    </div>
  )
}
