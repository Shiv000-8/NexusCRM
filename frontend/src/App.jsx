import { useEffect, useState, useCallback } from 'react'
import { api } from './api.js'
import Dashboard from './Dashboard.jsx'
import Analytics from './Analytics.jsx'
import Resource from './Resource.jsx'
import { RESOURCES } from './resources.js'

const VIEWS = ['dashboard', ...Object.keys(RESOURCES), 'analytics']
export default function App() {
  const [view, setView] = useState('dashboard')
  const [theme, setTheme] = useState(localStorage.getItem('nexus_crm_theme') || 'light')
  const [user, setUser] = useState(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loginError, setLoginError] = useState('')
  const [meta, setMeta] = useState(null)
  const [tick, setTick] = useState(0)
  const [toast, setToast] = useState('')
  const [connectionError, setConnectionError] = useState('')
  const notify = useCallback((m) => { setToast(m); setTimeout(() => setToast(''), 2500) }, [])
  const checkSession = useCallback(async () => {
    setConnectionError('')
    try {
      const session = await api('/api/auth/session')
      setUser(session.authenticated ? session.user : null)
    } catch (error) {
      setUser(null)
      setConnectionError(error.message)
    } finally {
      setAuthLoading(false)
    }
  }, [])
  const refresh = useCallback(() => {
    setTick((t) => t + 1)
    api('/api/meta')
      .then((data) => { setMeta(data); setConnectionError('') })
      .catch((error) => { setMeta(null); setConnectionError(error.message) })
  }, [])
  const signIn = async (event) => {
    event.preventDefault()
    setLoginError('')
    setConnectionError('')
    try {
      const session = await api('/api/auth/login', 'POST', { email, password })
      setUser(session.user)
      setPassword('')
    } catch (error) {
      if (error.status === 401 || error.status === 429 || error.status === 400) setLoginError(error.message)
      else setConnectionError(error.message)
    }
  }
  const signOut = async () => {
    try {
      await api('/api/auth/logout', 'POST')
    } catch (error) {
      notify(error.message)
    } finally {
      setUser(null)
      setMeta(null)
      setLoginError('')
    }
  }
  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('nexus_crm_theme', theme) }, [theme])
  useEffect(() => { checkSession() }, [checkSession])
  useEffect(() => {
    if (user) refresh()
  }, [user, refresh])
  useEffect(() => {
    const expireSession = () => {
      setUser(null)
      setMeta(null)
      setLoginError('Your session expired. Please sign in again.')
    }
    window.addEventListener('nexuscrm:unauthorized', expireSession)
    return () => window.removeEventListener('nexuscrm:unauthorized', expireSession)
  }, [])

  if (authLoading) {
    return <div className="login-shell"><div className="login-card"><p>Checking your admin session…</p></div></div>
  }
  if (!user) {
    return (
      <div className="login-shell">
        <form className="login-card" onSubmit={signIn}>
          <div className="login-mark">N</div>
          <p className="login-eyebrow">NEXUSCRM ENTERPRISE</p>
          <h1>Admin sign in</h1>
          <p className="login-copy">Sign in to access your customer workspace.</p>
          <label htmlFor="admin-email">Admin email</label>
          <input id="admin-email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required />
          <label htmlFor="admin-password">Password</label>
          <input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
          {(loginError || connectionError) && <p className="login-error" role="alert">{loginError || `Cannot reach the server: ${connectionError}`}</p>}
          {connectionError && <button className="btn ghost login-retry" type="button" onClick={checkSession}>Retry connection</button>}
          <button className="btn login-submit" type="submit" disabled={Boolean(connectionError)}>Sign in</button>
          <small>Initial admin credentials are printed once in the backend terminal during setup.</small>
        </form>
      </div>
    )
  }

  const ctx = { meta, tick, notify, refresh }
  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">NexusCRM Enterprise</div>
        {VIEWS.map((v) => <button key={v} className={'nav' + (v === view ? ' on' : '')} onClick={() => setView(v)}>{RESOURCES[v]?.title || v[0].toUpperCase() + v.slice(1)}</button>)}
      </aside>
      <main className="main">
        <div className="top"><h1>{RESOURCES[view]?.title || view[0].toUpperCase() + view.slice(1)}</h1>
          <div className="top-actions">
            <span className="admin-name">{user.full_name}</span>
            <button className="btn ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>{theme === 'dark' ? 'Light mode' : 'Dark mode'}</button>
            <button className="btn ghost" onClick={signOut}>Sign out</button>
          </div></div>
        {!meta ? <div className="card">
          <h2>{connectionError ? 'Could not connect to NexusCRM' : 'Connecting to the backend…'}</h2>
          {connectionError
            ? <><p>{connectionError}</p><p>Check that MySQL is running and the Node.js API is available on port 5000.</p><button className="btn" onClick={refresh}>Retry connection</button></>
            : <p>Make sure the Node.js API is running on port 5000.</p>}
        </div>
          : view === 'dashboard' ? <Dashboard {...ctx} />
          : view === 'analytics' ? <Analytics {...ctx} />
          : <Resource key={view} name={view} {...ctx} />}
      </main>
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
