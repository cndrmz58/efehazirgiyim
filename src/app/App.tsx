import {
  ArrowDownLeft, ArrowUpRight, BookOpen, CalendarDays, ChevronRight, FileCheck2,
  CircleHelp, Handshake, LayoutGrid, Menu, Settings, StickyNote, X,
} from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { SetupNotice } from '../components/SetupNotice'
import { NotificationMenu } from '../components/NotificationMenu'
import { PaymentsPage } from '../features/payments/PaymentsPage'
import { SettingsPage } from '../features/settings/SettingsPage'
import { OverviewPage } from '../features/overview/OverviewPage'
import { FirmsPage } from '../features/firms/FirmsPage'
import { CashbookWorkspace } from '../features/cashbook/CashbookWorkspace'
import { CalendarPage } from '../features/calendar/CalendarPage'
import { ChecksWorkspace } from '../features/checks/ChecksWorkspace'
import { NotesPage } from '../features/notes/NotesPage'
import { PaymentsProvider } from '../features/payments/PaymentsProvider'
import { getLoginClient, type AuthConfig } from '../features/auth/auth-client'
import { AccountMenu } from '../components/AccountMenu'
import { readEnvironment } from '../lib/environment'
import type { EnvironmentState } from '../lib/environment'
import { tr } from '../locales/tr'

const navigation = [
  { path: '/overview', label: tr.navigation.overview, icon: LayoutGrid },
  { path: '/payments', label: tr.navigation.payments, icon: ArrowUpRight },
  { path: '/cashbook', label: tr.navigation.cashbook, icon: BookOpen },
  { path: '/checks', label: tr.navigation.checks, icon: FileCheck2 },
  { path: '/collections', label: tr.navigation.collections, icon: ArrowDownLeft },
  { path: '/calendar', label: tr.navigation.calendar, icon: CalendarDays },
  { path: '/firms', label: tr.navigation.firms, icon: Handshake },
  { path: '/notes', label: tr.navigation.notes, icon: StickyNote },
  { path: '/settings', label: tr.navigation.settings, icon: Settings },
]

const AuthPage = lazy(() => import('../features/auth/AuthPage'))
const AuthGate = lazy(() => import('../features/auth/AuthPage').then(({ AuthGate: Gate }) => ({ default: Gate })))

function PlannedPage({ title, description }: { title: string; description?: string }) {
  return (
    <>
      <header className="page-heading"><div><p className="eyebrow">ÇALIŞMA ALANI</p><h1>{title}</h1></div></header>
      <section className="settings-card">
        <h2>Bu bölüm sonraki aşamada hazırlanacak</h2>
        <p className="page-description">{description ?? 'Şu anda ödeme tablosu, Genel Bakış, Firmalar ve Kasa Defteri arayüzü kullanılabilir.'}</p>
        <Link className="button-text inline-flex mt-5" to="/payments">Ödeme tablosuna dön <ChevronRight size={18} aria-hidden="true" /></Link>
      </section>
    </>
  )
}

function Workspace({ environment, authConfig }: { environment: EnvironmentState; authConfig: AuthConfig | null }) {
  const [menuOpen, setMenuOpen] = useState(false)
  const menuButton = useRef<HTMLButtonElement>(null)
  const { pathname, search } = useLocation()

  useEffect(() => {
    if (!menuOpen) return undefined
    document.body.classList.add('menu-open')
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setMenuOpen(false)
        menuButton.current?.focus()
      }
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.classList.remove('menu-open')
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [menuOpen])

  if (pathname === '/auth') return <Navigate to="/giris" replace />
  if (pathname === '/giris' || pathname === '/auth/callback') {
    return <Suspense fallback={<p role="status">Giriş yükleniyor…</p>}>
      <AuthPage key={pathname} config={authConfig} callback={pathname === '/auth/callback'} />
    </Suspense>
  }

  return (
    <PaymentsProvider client={authConfig ? getLoginClient(authConfig) : null}>
    <div className="app-shell">
      <a className="skip-link" href="#main-content">İçeriğe geç</a>
      <header className="mobile-header">
        <Link to="/payments" className="brand-link" onClick={() => setMenuOpen(false)}>
          <img className="brand-logo" src="/efe-hazir-giyim-logo.png" alt="EFE Hazır Giyim" />
        </Link>
        <button ref={menuButton} type="button" className="icon-button" aria-label={menuOpen ? 'Menüyü kapat' : 'Menüyü aç'} aria-expanded={menuOpen} aria-controls="primary-navigation" onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X aria-hidden="true" /> : <Menu aria-hidden="true" />}
        </button>
      </header>

      <aside className={`sidebar ${menuOpen ? 'sidebar-open' : ''}`} id="primary-navigation">
        <Link to="/payments" className="brand-link desktop-brand" onClick={() => setMenuOpen(false)}>
          <img className="brand-logo" src="/efe-hazir-giyim-logo.png" alt="EFE Hazır Giyim" />
        </Link>
        <p className="navigation-label">ÇALIŞMA ALANI</p>
        <nav aria-label="Ana menü">
          {navigation.map(({ path, label, icon: Icon }) => {
            const content = <><Icon size={19} aria-hidden="true" /><span>{label}</span></>
            return path === '/overview' || path === '/payments' || path === '/firms' || path === '/cashbook' || path === '/calendar' || path === '/checks' || path === '/notes' || path === '/settings' ? (
              <NavLink key={path} to={path} className={({ isActive }) => `nav-link ${isActive ? 'nav-link-active' : ''}`} onClick={() => setMenuOpen(false)}>
                {content}
              </NavLink>
            ) : (
              <button key={path} type="button" className="nav-link" disabled>{content}</button>
            )
          })}
        </nav>
        <div className="sidebar-bottom">
          <CircleHelp size={18} aria-hidden="true" />
          <div><p>Yardım</p><span>Erişim ve yetki için yöneticinize başvurun</span></div>
        </div>
      </aside>
      {menuOpen && <div className="menu-backdrop" aria-hidden="true" onClick={() => setMenuOpen(false)} />}

      <div className="workspace">
        <div className="workspace-header">
          <span>{tr.application} <ChevronRight size={14} aria-hidden="true" /> Çalışma Alanı</span>
          <div className="workspace-header-actions">
            <NotificationMenu client={authConfig ? getLoginClient(authConfig) : null} />
            {authConfig && <AccountMenu config={authConfig} />}
            {import.meta.env.DEV && <span className="development-badge">Geliştirme ortamı</span>}
          </div>
        </div>
        <main id="main-content" tabIndex={-1}>
          <SetupNotice environment={environment} />
          <Routes>
            <Route path="/" element={<Navigate to="/payments" replace />} />
            <Route path="/payments" element={<PaymentsPage key={new URLSearchParams(search).get('payment') ?? 'payments'} />} />
            <Route path="/overview" element={<OverviewPage />} />
            <Route path="/calendar" element={<CalendarPage client={authConfig ? getLoginClient(authConfig) : null} />} />
            <Route path="/firms" element={<FirmsPage client={authConfig ? getLoginClient(authConfig) : null} />} />
            <Route path="/cashbook" element={<CashbookWorkspace client={authConfig ? getLoginClient(authConfig) : null} />} />
            <Route path="/checks" element={<ChecksWorkspace client={authConfig ? getLoginClient(authConfig) : null} />} />
            <Route path="/notes" element={<NotesPage client={authConfig ? getLoginClient(authConfig) : null} />} />
            <Route path="/settings" element={<SettingsPage client={authConfig ? getLoginClient(authConfig) : null} />} />
            <Route path="/documents" element={<PlannedPage title={tr.navigation.documents} />} />
            {navigation.filter(({ path }) => !['/payments', '/settings', '/overview', '/firms', '/cashbook', '/calendar', '/checks', '/notes'].includes(path)).map(({ path, label }) => (
              <Route key={path} path={path} element={<PlannedPage title={label} />} />
            ))}
            <Route path="*" element={<PlannedPage title="Sayfa bulunamadı" />} />
          </Routes>
          <footer className="workspace-footer">EFE HAZIR GİYİM <span>Finansal Operasyonlar</span></footer>
        </main>
      </div>
    </div>
    </PaymentsProvider>
  )
}

export function App({ environment = readEnvironment(import.meta.env) }: { environment?: EnvironmentState }) {
  const authConfig = environment.status === 'configured' ? environment.config : null

  if (import.meta.env.PROD && !authConfig) {
    return (
      <main className="min-h-screen p-8">
        <section className="settings-card" role="alert">
          <h1>Güvenli giriş kullanılamıyor</h1>
          <p>Üretim Supabase ayarları eksik veya geçersiz. Çalışma alanı kapalı.</p>
          {environment.status === 'invalid' && <p>Kontrol edilecek alanlar: {environment.fields.join(', ')}.</p>}
        </section>
      </main>
    )
  }

  const workspace = <Workspace environment={environment} authConfig={authConfig} />

  return authConfig
    ? <Suspense fallback={<p role="status">Oturum kontrol ediliyor…</p>}><AuthGate config={authConfig}>{workspace}</AuthGate></Suspense>
    : workspace
}
