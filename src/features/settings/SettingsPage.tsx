import { useEffect, useRef, useState, type FormEvent } from 'react'
import type { SupabaseClient, User } from '@supabase/supabase-js'
import { z } from 'zod'

const nameSchema = z.string().trim().min(1).max(80)
const metadataSchema = z.object({ first_name: z.string().optional(), last_name: z.string().optional() })

export function SettingsPage({ client }: { client: SupabaseClient | null }) {
  const [user, setUser] = useState<User | null>(null)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [loading, setLoading] = useState(Boolean(client))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [feedback, setFeedback] = useState('')
  const activeUserId = useRef<string | null>(null)
  const identityVersion = useRef(0)

  useEffect(() => {
    if (!client) return
    let active = true
    let generation = 0
    let observedUserId: string | null | undefined

    const load = async (expectedUserId: string) => {
      const request = ++generation
      setLoading(true)
      setError('')
      try {
        const { data, error: loadError } = await client.auth.getUser()
        if (!active || request !== generation) return
        const metadata = metadataSchema.safeParse(data.user?.user_metadata)
        if (loadError || !data.user || data.user.id !== expectedUserId || !metadata.success) {
          setUser(null)
          setError('Hesap bilgileri yüklenemedi. Sayfayı yenileyip tekrar deneyin.')
          return
        }
        activeUserId.current = data.user.id
        setUser(data.user)
        setFirstName(metadata.data.first_name ?? '')
        setLastName(metadata.data.last_name ?? '')
      } catch {
        if (active && request === generation) setError('Hesap bilgileri yüklenemedi. Sayfayı yenileyip tekrar deneyin.')
      } finally {
        if (active && request === generation) setLoading(false)
      }
    }

    const { data: { subscription } } = client.auth.onAuthStateChange((_event, session) => {
      const sessionUserId = session?.user.id ?? null
      if (observedUserId !== sessionUserId) {
        observedUserId = sessionUserId
        activeUserId.current = null
        identityVersion.current += 1
        generation += 1
        setUser(null)
        setFirstName('')
        setLastName('')
        setFeedback('')
        setBusy(false)
        if (sessionUserId) {
          queueMicrotask(() => { if (active && observedUserId === sessionUserId) void load(sessionUserId) })
        } else {
          setLoading(false)
          setError('Oturum sona erdi. Yeniden giriş yapın.')
        }
      }
    })
    return () => {
      active = false
      generation += 1
      activeUserId.current = null
      identityVersion.current += 1
      subscription.unsubscribe()
    }
  }, [client])

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!client || !user || busy) return
    const first = nameSchema.safeParse(firstName)
    const last = nameSchema.safeParse(lastName)
    setFeedback('')
    if (!first.success || !last.success) {
      setError('Ad ve soyad için 1–80 karakter girin.')
      return
    }
    const userId = user.id
    const version = identityVersion.current
    const sameUser = () => activeUserId.current === userId && identityVersion.current === version
    setBusy(true)
    setError('')
    try {
      const { error: saveError } = await client.rpc('set_account_name', {
        expected_user_id: userId, first_name: first.data, last_name: last.data,
      })
      if (!sameUser()) return
      if (saveError) {
        setError('Bilgiler kaydedilemedi. Ad geçmişi bağlantısını ve oturumunuzu kontrol edin.')
        return
      }
      setFirstName(first.data)
      setLastName(last.data)
      setFeedback('Hesap bilgileri kaydedildi.')
    } catch {
      if (sameUser()) setError('Bağlantı hatası. Kaydedilip kaydedilmediğini kontrol edip tekrar deneyin.')
    } finally {
      if (sameUser()) setBusy(false)
    }
  }

  return (
    <>
      <header className="page-heading">
        <div><p className="eyebrow">ÇALIŞMA ALANI</p><h1>Ayarlar</h1><p className="page-description">Hesap bilgileri ve uygulama tercihleri.</p></div>
      </header>
      <section className="settings-card account-settings" aria-labelledby="account-settings-heading">
        <h2 id="account-settings-heading">Hesap bilgileri</h2>
        {!client ? <p className="page-description">Hesap bilgileri için bağlantı yapılandırılmalı.</p> : loading ? (
          <p role="status" className="page-description">Hesap bilgileri yükleniyor…</p>
        ) : user && (
          <form aria-label="Hesap bilgileri" onSubmit={(event) => void save(event)} noValidate>
            <p className="field-help">Ad ve soyad değişiklikleri sistemde geçmiş olarak saklanır.</p>
            <dl className="preference-list"><div><dt>E-posta</dt><dd>{user.email ?? 'E-posta bulunamadı'}</dd></div></dl>
            <div className="account-settings-fields">
              <label className="form-field">Ad
                <input autoComplete="given-name" maxLength={80} value={firstName} disabled={busy} onChange={(event) => { setFirstName(event.target.value); setFeedback('') }} />
              </label>
              <label className="form-field">Soyad
                <input autoComplete="family-name" maxLength={80} value={lastName} disabled={busy} onChange={(event) => { setLastName(event.target.value); setFeedback('') }} />
              </label>
            </div>
            <div className="form-actions"><button type="submit" className="button-primary" disabled={busy}>{busy ? 'Kaydediliyor…' : 'Bilgileri kaydet'}</button></div>
            {feedback && <p role="status" className="field-help">{feedback}</p>}
          </form>
        )}
        {error && <p className="form-error" role="alert">{error}</p>}
      </section>
      <section className="settings-card" aria-labelledby="preferences-heading">
        <h2 id="preferences-heading">Bölgesel tercihler</h2>
        <dl className="preference-list">
          <div><dt>Uygulama dili</dt><dd>Türkçe</dd></div>
          <div><dt>Saat dilimi</dt><dd>Europe/Istanbul</dd></div>
          <div><dt>Varsayılan para birimi</dt><dd>TL (TRY)</dd></div>
          <div><dt>Seçilebilir para birimleri</dt><dd>TL (TRY), Euro (EUR), ABD Doları (USD)</dd></div>
        </dl>
        <div className="planned-setting">
          <h3>Manuel döviz kuru · Planlanıyor</h3>
          <p>Elle doldurulabilecek kur alanının yeri ve kullanımı sonraki aşamada belirlenecek. Şu anda kur kaydedilmez ve dönüşüm hesabı yapılmaz.</p>
        </div>
      </section>
    </>
  )
}
