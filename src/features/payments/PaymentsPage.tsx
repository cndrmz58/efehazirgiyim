import { Pencil, Plus, RefreshCw, Search, SlidersHorizontal, Table2, Trash2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { EditorDialog } from '../../components/EditorDialog'
import { PrintMenu } from '../../components/PrintMenu'
import { currencies, defaultCurrency } from '../../lib/currencies'
import { tr } from '../../locales/tr'
import { PaymentForm } from './PaymentForm'
import { filterPayments, formatMoney, toMinorUnits, type Payment, type PaymentInput } from './payment-model'
import { usePayments } from './payment-store'

const labels = tr.payments
const months = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

function displayDate(date: string) {
  return date ? <time dateTime={date}>{date.split('-').reverse().join('.')}</time> : '—'
}

function timestampMicroseconds(value: string) {
  const fraction = /\.(\d+)(?:Z|[+-]\d{2}:\d{2})$/.exec(value)?.[1] ?? ''
  return BigInt(Date.parse(value)) * 1000n + BigInt(fraction.padEnd(6, '0').slice(3, 6))
}

export function PaymentsPage() {
  const store = usePayments()
  const { search } = useLocation()
  const targetId = new URLSearchParams(search).get('payment')
  const targetRow = useRef<HTMLTableRowElement>(null)
  const focusedTarget = useRef<string | null>(null)
  const [editor, setEditor] = useState<Payment | 'new' | null>(null)
  const [query, setQuery] = useState('')
  const [type, setType] = useState('')
  const [status, setStatus] = useState('')
  const [currency, setCurrency] = useState<string>(targetId ? '' : defaultCurrency)
  const [year, setYear] = useState('')
  const [month, setMonth] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const activeFilterCount = [type, status, year, month].filter(Boolean).length + (currency !== defaultCurrency ? 1 : 0)
  const filtered = Boolean(query || type || status || currency !== defaultCurrency || year || month)
  const payments = store.payments
  const years = [...new Set(payments.map(({ dueOn }) => dueOn.slice(0, 4)).filter(Boolean))].sort((left, right) => right.localeCompare(left))
  const organizations = new Map(store.organizations.map((organization) => [organization.id, organization]))
  const creatorLabels = new Map(store.creatorLabels.map(({ organization_id, user_id, display_name }) => [`${organization_id}:${user_id}`, display_name]))
  const historicalCreatorLabels = new Map(store.historicalCreatorLabels.map((label) => [label.organization_id, label]))
  const ready = store.status === 'ready'
  const visible = filterPayments(payments, { query, type, status, currency, year, month })

  useEffect(() => {
    if (ready && targetId && focusedTarget.current !== targetId && targetRow.current) {
      focusedTarget.current = targetId
      targetRow.current.scrollIntoView?.({ block: 'center', inline: 'nearest' })
      targetRow.current.focus({ preventScroll: true })
    }
  }, [ready, targetId, visible])

  function clearFilters() {
    setQuery('')
    setType('')
    setStatus('')
    setCurrency(defaultCurrency)
    setYear('')
    setMonth('')
  }

  async function save(input: PaymentInput) {
    if (await store.savePayment(input, editor && editor !== 'new' ? editor : undefined)) {
      setEditor(null)
      clearFilters()
      setCurrency(input.currency)
    }
  }

  function actions(payment: Payment, compact = false) {
    const organization = organizations.get(payment.organizationId)
    if (!organization?.canEdit) return null
    return (
      <div className={compact ? 'cashbook-row-actions' : 'row-actions payment-desktop-actions'}>
        <button type="button" className={compact ? 'cashbook-row-action' : 'button-text'} disabled={store.busy} aria-label={`Ödemeyi düzenle: ${payment.detail}`} title={compact ? 'Düzenle' : undefined} onClick={() => setEditor(payment)}>{compact ? <Pencil size={16} aria-hidden="true" /> : 'Düzenle'}</button>
        <button type="button" className={compact ? 'cashbook-row-action cashbook-row-delete' : 'button-text danger-text'} disabled={store.busy} aria-label={`Ödemeyi sil: ${payment.detail}`} title={compact ? 'Sil' : undefined} onClick={async () => {
          if (window.confirm(`“${payment.detail}” ödemesi silinsin mi? Silme işlemi denetim geçmişine kaydedilir.`) && await store.deletePayment(payment)) {
            if (editor !== 'new' && editor?.id === payment.id) setEditor(null)
          }
        }}>{compact ? <Trash2 size={16} aria-hidden="true" /> : 'Sil'}</button>
      </div>
    )
  }

  function organizationName(payment: Payment) {
    return store.organizations.length > 1 && <span className="field-help">{organizations.get(payment.organizationId)?.name ?? '—'}</span>
  }

  function creatorName(payment: Payment) {
    const historical = historicalCreatorLabels.get(payment.organizationId)
    if (historical && timestampMicroseconds(payment.createdAt) <= timestampMicroseconds(historical.through_created_at)) {
      return <span>{historical.display_name}<sup aria-hidden="true">*</sup><span className="sr-only"> (eski kayıt için atanmış gösterim)</span></span>
    }
    return payment.createdBy ? creatorLabels.get(`${payment.organizationId}:${payment.createdBy}`) ?? labels.unknownCreator : labels.unknownCreator
  }

  return (
    <div className="payments-page">
      <header className="page-heading">
        <div>
          <p className="eyebrow">ÖDEME TAKİBİ</p>
          <h1>{labels.title}</h1>
          <p className="page-description">{labels.description}</p>
        </div>
        <div className="payments-heading-actions print-hidden">
          <div className="payment-add-action">
            <button type="button" className="button-primary" disabled={!ready || !store.canEdit} aria-describedby="entry-unavailable" onClick={() => setEditor('new')}>
              <Plus size={18} aria-hidden="true" /> Ödeme Ekle
            </button>
            <p id="entry-unavailable" className="entry-help">{!ready ? 'Kayıtlar yüklendiğinde kullanılabilir' : store.canEdit ? 'Ortak veritabanına kaydedilir' : 'Kayıt ekleme yetkiniz yok'}</p>
          </div>
          <PrintMenu />
        </div>
      </header>

      {store.error && (editor === null || (store.status !== 'ready' && store.status !== 'loading')) && <p className="form-error" role="alert">{store.error}</p>}
      {store.feedback && <p className="action-feedback" role="status">{store.feedback}</p>}
      {ready && targetId && !payments.some(({ id }) => id === targetId) && <p className="form-error" role="alert">İstenen ödeme bulunamadı veya bu kayda erişiminiz yok.</p>}

      {editor !== null && (ready || store.status === 'loading') && (
        <EditorDialog busy={store.busy} labelledBy="payment-form-heading" onDismiss={() => setEditor(null)}>
          <PaymentForm key={editor === 'new' ? 'new' : editor.id} original={editor === 'new' ? null : editor} organizations={store.organizations} busy={store.busy} error={store.error} onSave={save} onCancel={() => setEditor(null)} />
        </EditorDialog>
      )}

      {store.status === 'unconfigured' ? (
        <section className="settings-card"><h2>Veri bağlantısı yapılandırılmadı</h2><p className="page-description">Ödemeler için Supabase bağlantı ayarları gerekir.</p></section>
      ) : store.status === 'loading' ? (
        <section className="settings-card"><p role="status">Ödemeler yükleniyor…</p></section>
      ) : store.status === 'error' ? (
        <section className="settings-card"><h2>Ödemeler yüklenemedi</h2><p className="page-description">Eksik veya eski kayıt gösterilmiyor.</p>
          <button type="button" className="button-secondary mt-5" onClick={store.reload}><RefreshCw size={16} aria-hidden="true" /> Yeniden dene</button></section>
      ) : (
      <section className="table-card" aria-label="Ödeme kayıtları">
        <div className="table-card-heading">
          <div className="flex items-center gap-3">
            <h2>Ödeme Tablosu</h2>
            <span className="record-count">{visible.length} / {payments.length} kayıt</span>
          </div>
          <div className="table-heading-actions">
            <button type="button" className="button-secondary" onClick={store.reload}><RefreshCw size={16} aria-hidden="true" /> Yenile</button>
          </div>
        </div>

        <form className="table-filters" role="search" aria-label="Ödemeleri filtrele" onSubmit={(event) => event.preventDefault()}>
          <label className="search-field">
            <span className="sr-only">Ödeme ara</span>
            <Search size={18} aria-hidden="true" />
            <input type="search" placeholder="Ödeme veya açıklama ara…" value={query} onChange={(event) => setQuery(event.target.value)} />
          </label>
          <button type="button" className="button-secondary filter-toggle" aria-expanded={filtersOpen} aria-controls="payment-filter-fields" onClick={() => setFiltersOpen(!filtersOpen)}>
            <SlidersHorizontal size={16} aria-hidden="true" /> Filtreler{activeFilterCount > 0 && ` (${activeFilterCount})`}
          </button>
          <div id="payment-filter-fields" className={`filter-fields ${filtersOpen ? '' : 'filter-fields-closed'}`}>
          <label className="filter-field">
            <span>Ödeme türü</span>
            <select value={type} onChange={(event) => setType(event.target.value)}>
              <option value="">Tüm türler</option>
              {Object.entries(labels.types).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>Durum</span>
            <select value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">Tüm durumlar</option>
              {Object.entries(labels.statuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>Para birimi</span>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              <option value="">Tüm para birimleri</option>
              {currencies.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>Vade yılı</span>
            <select value={year} onChange={(event) => setYear(event.target.value)}>
              <option value="">Tüm yıllar</option>
              {years.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label className="filter-field">
            <span>Vade ayı</span>
            <select value={month} onChange={(event) => setMonth(event.target.value)}>
              <option value="">Tüm aylar</option>
              {months.map((label, index) => {
                const value = String(index + 1).padStart(2, '0')
                return <option key={value} value={value}>{label}</option>
              })}
            </select>
          </label>
          {filtered && <button className="button-text filter-reset" type="button" onClick={clearFilters}>Filtreleri temizle</button>}
          </div>
        </form>

        {visible.length > 0 && <p className="payment-scroll-hint">Tüm sütunları ve işlemleri görmek için tabloyu yatay kaydırın.</p>}
        <div className={`table-scroll ${visible.length ? 'populated-payment-table' : ''}`} tabIndex={0} role="region" aria-label="Ödeme tablosu">
          <table className="payments-table">
            <caption className="sr-only">Ortak veritabanındaki ödeme kayıtları.</caption>
            <colgroup>
              <col className="payment-col-detail" /><col className="payment-col-kind" /><col className="payment-col-kind" />
              <col className="payment-col-amount" /><col className="payment-col-amount" />
              <col className="payment-col-due" /><col className="payment-col-paid" /><col className="payment-col-status" />
              <col className="payment-col-creator" /><col className="payment-col-notes" /><col className="payment-col-actions" />
            </colgroup>
            <thead>
              <tr>
                <th scope="col">{labels.detail}</th>
                <th scope="col">{labels.type}</th>
                <th scope="col">{labels.paymentMethod}</th>
                <th scope="col" className="amount-heading">{labels.amount}</th>
                <th scope="col" className="amount-heading">{labels.remainingAmount}</th>
                <th scope="col">{labels.dueDate}</th>
                <th scope="col">{labels.date}</th>
                <th scope="col">{labels.status}</th>
                <th scope="col">{labels.creator}</th>
                <th scope="col">{labels.notes}</th>
                <th scope="col" className="payment-compact-actions">İşlemler</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((payment) => (
                <tr key={payment.id} ref={payment.id === targetId ? targetRow : undefined} tabIndex={payment.id === targetId ? -1 : undefined} className={`payment-row${payment.status === 'unpaid' || payment.status === 'partially_paid' ? ' payment-row-not-paid' : ''}${payment.id === targetId ? ' payment-row-target' : ''}`}>
                  <td><strong>{payment.detail}</strong>{organizationName(payment)}{actions(payment)}</td>
                  <td>{labels.types[payment.type]}</td>
                  <td>{payment.paymentMethod ? labels.paymentMethods[payment.paymentMethod] : 'Belirtilmedi'}</td>
                  <td className="amount-cell">{formatMoney(toMinorUnits(payment.amount), payment.currency)}</td>
                  <td className="amount-cell">{formatMoney(toMinorUnits(payment.remainingAmount), payment.currency)}</td>
                  <td className="date-cell">{displayDate(payment.dueOn)}</td>
                  <td className="date-cell">{displayDate(payment.paidOn)}</td>
                  <td><span className={`payment-status status-${payment.status.replace('_', '-')}`}>{labels.statuses[payment.status]}</span></td>
                  <td>{creatorName(payment)}</td>
                  <td className="notes-cell">{payment.notes || '—'}</td>
                  <td className="payment-compact-actions">{actions(payment, true)}</td>
                </tr>
              ))}
              {visible.length === 0 && <tr>
                <td colSpan={11}>
                  <div className="empty-state" aria-live="polite">
                    <span className="empty-icon"><Table2 size={28} aria-hidden="true" /></span>
                    <h3>{filtered || payments.length > 0 ? 'Filtrelere uygun kayıt bulunamadı' : 'Henüz ödeme kaydı yok'}</h3>
                    <p>{store.canEdit ? 'Ödeme Ekle düğmesiyle ilk kaydı oluşturabilirsiniz.' : store.organizations.length === 0 ? 'Hesabınıza ödeme erişimi atanmamış. Yöneticinize başvurun.' : 'Ödeme kaydı ekleme yetkiniz yok.'}</p>
                  </div>
                </td>
              </tr>}
            </tbody>
          </table>
        </div>
        <div className="table-footer">
          <span>İşlem Yapan: kaydı oluşturan hesap · * Eski kayıt için atanmış gösterim</span>
          <span>Varsayılan para birimi: TL · EUR ve USD seçilebilir</span>
          <span>Otomatik kur dönüşümü yapılmaz</span>
        </div>
      </section>
      )}
    </div>
  )
}
