import { ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { EditorDialog } from '../../components/EditorDialog'
import { tr } from '../../locales/tr'
import { formatMoney, localIsoDate, toMinorUnits, type Payment } from '../payments/payment-model'
import { usePayments } from '../payments/payment-store'

const monthFormat = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const weekdays = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']

export function CalendarPage() {
  const store = usePayments()
  const [month, setMonth] = useState(() => `${localIsoDate().slice(0, 7)}-01`)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)
  const date = new Date(`${month}T00:00:00Z`)
  const year = date.getUTCFullYear()
  const monthIndex = date.getUTCMonth()
  const firstWeekday = (date.getUTCDay() + 6) % 7
  const daysInMonth = new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
  const dayCount = Math.ceil((firstWeekday + daysInMonth) / 7) * 7
  const openPayments = store.payments.filter((payment) => payment.status === 'unpaid' || payment.status === 'partially_paid')
  const byDay = new Map<string, Payment[]>()
  for (const payment of openPayments) {
    if (!payment.dueOn.startsWith(month.slice(0, 7))) continue
    const records = byDay.get(payment.dueOn) ?? []
    records.push(payment)
    byDay.set(payment.dueOn, records)
  }
  for (const records of byDay.values()) {
    records.sort((left, right) => left.detail.localeCompare(right.detail, 'tr-TR') || left.id.localeCompare(right.id))
  }
  const organizations = new Map(store.organizations.map(({ id, name }) => [id, name]))
  const selectedPayments = selectedDay ? byDay.get(selectedDay) ?? [] : []

  function changeMonth(offset: number) {
    const next = new Date(Date.UTC(year, monthIndex + offset, 1))
    setMonth(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`)
    setSelectedDay(null)
  }

  return (
    <div className="calendar-page">
      <header className="page-heading">
        <div><p className="eyebrow">ÖDEME TAKİBİ</p><h1>Takvim</h1>
          <p className="page-description">Vade tarihine göre ödenmemiş ve kısmen ödenmiş kayıtlar. Vade tarihi olmayan kayıtlar takvimde gösterilmez.</p></div>
        {store.status === 'ready' && <button type="button" className="button-secondary" onClick={store.reload}><RefreshCw size={16} aria-hidden="true" /> Yenile</button>}
      </header>
      {store.status === 'unconfigured' ? (
        <section className="settings-card"><h2>Veri bağlantısı yapılandırılmadı</h2><p className="page-description">Takvim için Supabase bağlantı ayarları gerekir.</p></section>
      ) : store.status === 'loading' ? (
        <section className="settings-card"><p role="status">Ödemeler yükleniyor…</p></section>
      ) : store.status === 'error' ? (
        <section className="settings-card"><h2>Takvim yüklenemedi</h2><p className="form-error" role="alert">{store.error}</p>
          <button type="button" className="button-secondary mt-5" onClick={store.reload}>Yeniden dene</button></section>
      ) : (
        <section className="settings-card calendar-card" aria-label="Ödeme takvimi">
          <div className="calendar-heading">
            <button type="button" className="calendar-nav" aria-label="Önceki ay" onClick={() => changeMonth(-1)}><ChevronLeft size={20} aria-hidden="true" /></button>
            <h2 aria-live="polite">{monthFormat.format(date)}</h2>
            <button type="button" className="calendar-nav" aria-label="Sonraki ay" onClick={() => changeMonth(1)}><ChevronRight size={20} aria-hidden="true" /></button>
          </div>
          {store.organizations.length === 0 && <p className="calendar-access">Hesabınıza ödeme erişimi atanmamış. Yöneticinize başvurun.</p>}
          <table className="calendar-grid" aria-label={`${monthFormat.format(date)} ödeme takvimi`}>
            <thead><tr>{weekdays.map((day) => <th key={day} scope="col">{day}</th>)}</tr></thead>
            <tbody>{Array.from({ length: dayCount / 7 }, (_, week) => (
              <tr key={week}>{Array.from({ length: 7 }, (_, weekday) => {
                const day = week * 7 + weekday - firstWeekday + 1
                if (day < 1 || day > daysInMonth) return <td key={weekday} className="calendar-outside" />
                const dayIso = `${month.slice(0, 7)}-${String(day).padStart(2, '0')}`
                const records = byDay.get(dayIso) ?? []
                const count = records.length
                const fullDate = dateFormat.format(new Date(`${dayIso}T00:00:00Z`))
                return <td key={weekday} className={count ? 'calendar-day-has-payments' : ''}>
                  {count ? <button type="button" className="calendar-day-button" aria-label={`${fullDate}: ${count} açık ödeme`} onClick={() => setSelectedDay(dayIso)}>
                    <span className="calendar-day-number">{day}</span><span className="calendar-count">{count} <span>ödeme</span></span>
                    <span className="calendar-previews" aria-hidden="true">
                      {records.slice(0, 2).map((payment) => <span className="calendar-preview" key={payment.id}>
                        <span className="calendar-preview-name">{payment.detail}</span>
                        <span className="calendar-preview-amount">{formatMoney(toMinorUnits(payment.remainingAmount), payment.currency)}</span>
                      </span>)}
                      {count > 2 && <span className="calendar-more">+{count - 2} diğer</span>}
                    </span>
                  </button> : <span className="calendar-empty-day">{day}</span>}
                </td>
              })}</tr>
            ))}</tbody>
          </table>
        </section>
      )}
      {selectedDay && store.status === 'ready' && (
        <EditorDialog busy={false} labelledBy="calendar-detail-heading" onDismiss={() => setSelectedDay(null)}>
          <section className="settings-card calendar-dialog">
            <div className="calendar-dialog-heading">
              <div><p className="eyebrow">AÇIK ÖDEMELER</p><h2 id="calendar-detail-heading">{dateFormat.format(new Date(`${selectedDay}T00:00:00Z`))}</h2></div>
              <button type="button" className="calendar-nav" aria-label="Detayı kapat" onClick={() => setSelectedDay(null)}><X size={20} aria-hidden="true" /></button>
            </div>
            {selectedPayments.length === 0 ? <p className="page-description">Bu gün için açık ödeme bulunamadı.</p> : (
              <ul className="calendar-detail-list">
                {selectedPayments.map((payment) => <li key={payment.id}>
                  <div><strong>{payment.detail}</strong><p>{organizations.get(payment.organizationId) ?? '—'} · {tr.payments.types[payment.type]}</p>
                    <span className={`payment-status status-${payment.status.replace('_', '-')}`}>{tr.payments.statuses[payment.status]}</span></div>
                  <div className="calendar-detail-amount"><span>Kalan</span><strong>{formatMoney(toMinorUnits(payment.remainingAmount), payment.currency)}</strong></div>
                  <Link className="button-secondary calendar-payment-link" to={`/payments?payment=${encodeURIComponent(payment.id)}`}>Ödemeye git</Link>
                </li>)}
              </ul>
            )}
          </section>
        </EditorDialog>
      )}
    </div>
  )
}
