import type { SupabaseClient } from '@supabase/supabase-js'
import { ChevronLeft, ChevronRight, RefreshCw, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { EditorDialog } from '../../components/EditorDialog'
import { tr } from '../../locales/tr'
import { formatCheckAmount, type CheckRecord } from '../checks/check-model'
import { loadChecks, type ChecksWorkspace } from '../checks/check-repository'
import { formatMoney, localIsoDate, toMinorUnits, type Payment } from '../payments/payment-model'
import { usePayments } from '../payments/payment-store'

const monthFormat = new Intl.DateTimeFormat('tr-TR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const dateFormat = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
const weekdays = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz']

type ChecksState =
  | { status: 'loading'; client: SupabaseClient; workspace: null; error: null }
  | { status: 'ready'; client: SupabaseClient; workspace: ChecksWorkspace; error: null }
  | { status: 'error'; client: SupabaseClient; workspace: null; error: string }

export function CalendarPage({ client }: { client: SupabaseClient | null }) {
  const store = usePayments()
  const [checksState, setChecksState] = useState<ChecksState | null>(null)
  const [checksReloadKey, setChecksReloadKey] = useState(0)
  const generation = useRef(0)
  const userId = useRef<string | null>(null)
  const [month, setMonth] = useState(() => `${localIsoDate().slice(0, 7)}-01`)
  const [today, setToday] = useState(localIsoDate)
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  useEffect(() => {
    let timer: number
    function scheduleNextDay() {
      const now = new Date()
      const nextDay = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timer = window.setTimeout(() => {
        setToday(localIsoDate())
        scheduleNextDay()
      }, nextDay.getTime() - now.getTime() + 50)
    }
    function updateOnVisibility() {
      if (document.visibilityState !== 'visible') return
      window.clearTimeout(timer)
      setToday(localIsoDate())
      scheduleNextDay()
    }
    scheduleNextDay()
    document.addEventListener('visibilitychange', updateOnVisibility)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', updateOnVisibility)
    }
  }, [])

  useEffect(() => {
    if (!client) return
    const request = ++generation.current
    void loadChecks(client).then((result) => {
      if (request !== generation.current) return
      if (result.ok) {
        userId.current = result.value.userId
        setChecksState({ status: 'ready', client, workspace: result.value, error: null })
      } else {
        setChecksState({ status: 'error', client, workspace: null, error: tr.checks.failures[result.reason] })
      }
    })
    return () => { generation.current += 1 }
  }, [client, checksReloadKey])

  useEffect(() => {
    if (!client) return
    const { data: { subscription } } = client.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        generation.current += 1
        userId.current = null
        setChecksState({ status: 'loading', client, workspace: null, error: null })
      } else if (session) {
        const changed = userId.current !== null && session.user.id !== userId.current
        const signedIn = event === 'SIGNED_IN' && userId.current === null
        userId.current = session.user.id
        if (changed || signedIn) {
          generation.current += 1
          setChecksState({ status: 'loading', client, workspace: null, error: null })
          setChecksReloadKey((key) => key + 1)
        }
      }
    })
    return () => {
      userId.current = null
      subscription.unsubscribe()
    }
  }, [client])

  function reload() {
    generation.current += 1
    if (client) setChecksState({ status: 'loading', client, workspace: null, error: null })
    setChecksReloadKey((key) => key + 1)
    store.reload()
  }

  const checks = checksState?.client === client && checksState.status === 'ready' ? checksState.workspace.checks : []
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
  const checksByDay = new Map<string, CheckRecord[]>()
  for (const check of checks) {
    if (!check.dueOn.startsWith(month.slice(0, 7))) continue
    const records = checksByDay.get(check.dueOn) ?? []
    records.push(check)
    checksByDay.set(check.dueOn, records)
  }
  for (const records of checksByDay.values()) {
    records.sort((left, right) => left.counterparty.localeCompare(right.counterparty, 'tr-TR') || left.id.localeCompare(right.id))
  }
  const organizations = new Map(store.organizations.map(({ id, name }) => [id, name]))
  const checkOrganizations = new Map(checksState?.status === 'ready' && checksState.client === client
    ? checksState.workspace.organizations.map(({ id, name }) => [id, name])
    : [])
  const selectedPayments = selectedDay ? byDay.get(selectedDay) ?? [] : []
  const selectedChecks = selectedDay ? checksByDay.get(selectedDay) ?? [] : []

  function changeMonth(offset: number) {
    const next = new Date(Date.UTC(year, monthIndex + offset, 1))
    setMonth(`${next.getUTCFullYear()}-${String(next.getUTCMonth() + 1).padStart(2, '0')}-01`)
    setSelectedDay(null)
  }

  return (
    <div className="calendar-page">
      <header className="page-heading">
        <div><p className="eyebrow">VADE TAKİBİ</p><h1>Takvim</h1>
          <p className="page-description">Vade tarihine göre açık ödemeler ve tüm çekler gösterilir. Vade tarihi olmayan ödemeler takvimde gösterilmez.</p></div>
        {store.status === 'ready' && <button type="button" className="button-secondary" onClick={reload}><RefreshCw size={16} aria-hidden="true" /> Yenile</button>}
      </header>
      {store.status === 'unconfigured' ? (
        <section className="settings-card"><h2>Veri bağlantısı yapılandırılmadı</h2><p className="page-description">Takvim için Supabase bağlantı ayarları gerekir.</p></section>
      ) : store.status === 'loading' ? (
        <section className="settings-card"><p role="status">Ödemeler yükleniyor…</p></section>
      ) : store.status === 'error' ? (
        <section className="settings-card"><h2>Takvim yüklenemedi</h2><p className="form-error" role="alert">{store.error}</p>
          <button type="button" className="button-secondary mt-5" onClick={reload}>Yeniden dene</button></section>
      ) : (
        <section className="settings-card calendar-card" aria-label="Ödeme takvimi">
          {!client ? <p className="calendar-access">{tr.checks.unconfigured} Takvim yalnızca ödemeleri gösterir.</p>
            : !checksState || checksState.client !== client || checksState.status === 'loading'
              ? <p role="status">{tr.checks.loading}</p>
              : checksState.status === 'error'
                ? <p className="calendar-access" role="alert">Çekler takvimde gösterilemiyor. {checksState.error} Takvim yalnızca ödemeleri gösterir.</p>
                : checksState.workspace.organizations.length === 0
                  ? <p className="calendar-access">{tr.checks.noAccess}</p>
                  : null}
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
                const isToday = dayIso === today
                const records = byDay.get(dayIso) ?? []
                const dayChecks = checksByDay.get(dayIso) ?? []
                const count = records.length + dayChecks.length
                const counts = [records.length ? `${records.length} açık ödeme` : '', dayChecks.length ? `${dayChecks.length} çek` : ''].filter(Boolean).join(', ')
                const previews = [
                  ...records.map((payment) => ({ key: `payment-${payment.id}`, name: payment.detail, amount: formatMoney(toMinorUnits(payment.remainingAmount), payment.currency) })),
                  ...dayChecks.map((check) => ({ key: `check-${check.id}`, name: `${tr.checks.directions[check.direction]} çek: ${check.counterparty}`, amount: formatCheckAmount(check.amount) })),
                ]
                const fullDate = dateFormat.format(new Date(`${dayIso}T00:00:00Z`))
                const dayClass = records.length ? 'calendar-day-has-payments' : dayChecks.length ? 'calendar-day-has-checks' : ''
                return <td key={weekday} className={`${dayClass}${isToday ? ' calendar-day-today' : ''}`}>
                  {count ? <button type="button" className="calendar-day-button" aria-label={`${fullDate}: ${counts}`} aria-current={isToday ? 'date' : undefined} onClick={() => setSelectedDay(dayIso)}>
                    <span className="calendar-day-number">{day}</span>{isToday && <span className="calendar-today-label">Bugün</span>}
                    <span className="calendar-count">{count} <span>{dayChecks.length ? 'kayıt' : 'ödeme'}</span></span>
                    <span className="calendar-previews" aria-hidden="true">
                      {previews.slice(0, 2).map((preview) => <span className="calendar-preview" key={preview.key}>
                        <span className="calendar-preview-name">{preview.name}</span>
                        <span className="calendar-preview-amount">{preview.amount}</span>
                      </span>)}
                      {count > 2 && <span className="calendar-more">+{count - 2} diğer</span>}
                    </span>
                  </button> : <time className="calendar-empty-day" dateTime={dayIso} aria-current={isToday ? 'date' : undefined}>
                    <span className="calendar-day-number">{day}</span>{isToday && <span className="calendar-today-label">Bugün</span>}
                  </time>}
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
              <div><p className="eyebrow">ÖDEMELER VE ÇEKLER</p><h2 id="calendar-detail-heading">{dateFormat.format(new Date(`${selectedDay}T00:00:00Z`))}</h2></div>
              <button type="button" className="calendar-nav" aria-label="Detayı kapat" onClick={() => setSelectedDay(null)}><X size={20} aria-hidden="true" /></button>
            </div>
            {selectedPayments.length === 0 && selectedChecks.length === 0 ? <p className="page-description">Bu gün için kayıt bulunamadı.</p> : (
              <ul className="calendar-detail-list">
                {selectedPayments.map((payment) => <li key={`payment-${payment.id}`}>
                  <div><strong>{payment.detail}</strong><p>{organizations.get(payment.organizationId) ?? '—'} · {tr.payments.types[payment.type]}</p>
                    <span className={`payment-status status-${payment.status.replace('_', '-')}`}>{tr.payments.statuses[payment.status]}</span></div>
                  <div className="calendar-detail-amount"><span>Kalan</span><strong>{formatMoney(toMinorUnits(payment.remainingAmount), payment.currency)}</strong></div>
                  <Link className="button-secondary calendar-payment-link" to={`/payments?payment=${encodeURIComponent(payment.id)}`}>Ödemeye git</Link>
                </li>)}
                {selectedChecks.map((check) => <li key={`check-${check.id}`}>
                  <div><strong>{tr.checks.directions[check.direction]} çek · {check.counterparty}</strong>
                    <p>{checkOrganizations.get(check.organizationId) ?? '—'} · {tr.checks.checkNumber}: {check.checkNumber}</p>
                    <span className={`check-status check-status-${check.status}`}>{tr.checks.statuses[check.status]}</span></div>
                  <div className="calendar-detail-amount"><span>{tr.checks.amount}</span><strong>{formatCheckAmount(check.amount)}</strong></div>
                  <Link className="button-secondary calendar-payment-link" to="/checks">Çek yönetimine git</Link>
                </li>)}
              </ul>
            )}
          </section>
        </EditorDialog>
      )}
    </div>
  )
}
