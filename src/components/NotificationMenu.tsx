import { Bell } from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useCallback, useEffect, useState } from 'react'
import {
  clearNotifications,
  loadDuePaymentNotifications,
  markNotificationRead,
  type DuePaymentNotification,
} from '../features/notifications/notification-repository'
import { formatMoney, toMinorUnits } from '../features/payments/payment-model'

export function NotificationMenu({ client }: { client: SupabaseClient | null }) {
  const [open, setOpen] = useState(false)
  const [notifications, setNotifications] = useState<DuePaymentNotification[]>([])
  const [loading, setLoading] = useState(() => client ? true : false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(() => {
    if (!client) return
    void loadDuePaymentNotifications(client).then((result) => {
      setLoading(false)
      if (result.ok) {
        setNotifications(result.value)
        setError(null)
      } else {
        setNotifications([])
        setError(result.reason === 'forbidden'
          ? 'Bildirimlere erişmek için yeniden giriş yapın.'
          : result.reason === 'incomplete'
            ? 'Bildirimler eksik yüklenmedi.'
            : 'Bildirimler yüklenemedi.')
      }
    })
  }, [client])

  useEffect(() => {
    reload()
    if (!client) return undefined
    const interval = window.setInterval(reload, 60_000)
    const onFocus = () => reload()
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(interval)
      window.removeEventListener('focus', onFocus)
    }
  }, [client, reload])

  async function markRead(notification: DuePaymentNotification) {
    if (!client || notification.readAt) return
    const result = await markNotificationRead(client, notification.id)
    if (result.ok) {
      setNotifications((current) => current.map((item) => item.id === notification.id
        ? { ...item, readAt: new Date().toISOString() }
        : item))
    } else {
      setError('Bildirim okundu olarak işaretlenemedi.')
    }
  }

  async function clearAll() {
    if (!client) return
    const result = await clearNotifications(client)
    if (result.ok) setNotifications([])
    else setError('Bildirimler temizlenemedi.')
  }

  const unreadCount = notifications.filter(({ readAt }) => !readAt).length

  return (
    <div className="notification-menu">
      <button type="button" className="notification-trigger" aria-label={unreadCount ? `Bildirimler, ${unreadCount} okunmamış` : 'Bildirimler'} aria-expanded={open} aria-controls="notification-panel" onClick={() => { setOpen(!open); if (!open) { setLoading(true); reload() } }}>
        <Bell size={21} strokeWidth={2} aria-hidden="true" />
        {unreadCount > 0 && <span className="notification-badge" aria-hidden="true">{unreadCount > 99 ? '99+' : unreadCount}</span>}
      </button>
      <div id="notification-panel" className="notification-popover" role="region" aria-label="Bildirimler" hidden={!open}>
        <div className="notification-menu-heading">
          <p className="notification-menu-label">Bildirimler</p>
          {notifications.length > 0 && <button type="button" className="notification-clear" onClick={clearAll}>Tümünü temizle</button>}
        </div>
        {loading && <p className="notification-empty">Yükleniyor…</p>}
        {!loading && error && <p className="notification-error" role="alert">{error}</p>}
        {!loading && !error && notifications.length === 0 && <p className="notification-empty">Yeni bildirim yok.</p>}
        {!loading && notifications.map((notification) => (
          <button
            type="button"
            key={notification.id}
            className={`notification-item ${notification.readAt ? 'notification-item-read' : ''}`}
            onClick={() => markRead(notification)}
          >
            <strong>{notification.detail}</strong>
            <span>{notification.reminderDays === 1 ? 'Vadesine 1 gün kaldı' : 'Vadesine 3 gün kaldı'}</span>
            <span>{notification.dueOn} · {formatMoney(toMinorUnits(notification.remainingAmount), notification.currency)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
