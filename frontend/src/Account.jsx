import { useEffect, useState } from 'react'
import './Account.css'
import { createPortal } from 'react-dom'
import AddCar from './AddCar.jsx'

async function account(action = '', fields = {}) {
  const root = '/api/account/'
  const session = await fetch(root, { cache: 'no-store' })
  if (!session.ok) throw new Error('Account service unavailable.')
  const current = await session.json()
  if (!action) return current
  const response = await fetch(root + action + '/', {
    method: 'POST',
    headers: { 'X-CSRFToken': current.csrf },
    body: new URLSearchParams(fields),
  })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(result.error || 'Please refresh and try again.')
  return result
}

export function AccountMenu({ onListed, onSignedOut, myCars = false }) {
  const [name, setName] = useState('')
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    account().then(data => setName(data.name)).catch(() => setName(''))
  }, [])
  async function logout() {
    try {
      await account('logout')
      onSignedOut()
      setName('')
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return <nav className="account-menu" aria-label="Account">
    {name ? <>
      {createPortal(<AddCar onListed={onListed} />, document.body)}
      <span>{failed ? 'Sign out failed. Try again.' : name}</span>
      {!myCars && <a href="/my-cars">My Cars</a>}
      <button onClick={logout}>Sign out</button>
    </> : <a href="/login">Login</a>}
  </nav>
}

const labels = { login: 'Sign in', signup: 'Send verification code', verify: 'Verify email', password: 'Create account' }

export function LoginPage() {
  const [step, setStep] = useState('login')
  const [terminalCode, setTerminalCode] = useState(false)
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const login = step === 'login'
  function change(next) {
    setMessage('')
    setStep(next)
  }
  async function submit(event, action = step) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setMessage('')
    const fields = action === 'signup' ? { name, email } :
      Object.fromEntries(new FormData(event.currentTarget))
    try {
      const result = await account(action, fields)
      if (action === 'signup') {
        const consoleOnly = result.delivery === 'console'
        setTerminalCode(consoleOnly)
        change('verify')
        if (step === 'verify') setMessage(consoleOnly ? 'New code printed in the Django terminal.' : 'New code sent.')
      } else if (action === 'verify') change('password')
      else {
        const params = new URLSearchParams(window.location.search)
        const next = params.get('next')
        if (next === 'checkout') {
          const checkout = new URLSearchParams({ next, vin: params.get('vin'), action: params.get('action') })
          window.location.replace('/?' + checkout)
        } else window.location.replace(next === 'my-cars' ? '/my-cars' : '/')
      }
    } catch (error) {
      setMessage(error.message)
    } finally {
      setBusy(false)
    }
  }
  return <div className="account-page">
    <section aria-label="AutoDrive account">
      <a href="/">← AutoDrive Dealership</a>
      <h1>{login ? 'Welcome back' : step === 'verify' ? (terminalCode ? 'Check the Django terminal' : 'Check your email') :
        step === 'password' ? 'Choose a password' : 'Create an account'}</h1>
      <div className="account-tabs">
        <button disabled={busy} aria-pressed={login} onClick={() => change('login')}>Sign in</button>
        <button disabled={busy} aria-pressed={!login} onClick={() => change('signup')}>Sign up</button>
      </div>
      <form key={step} onSubmit={submit}>
        {step === 'signup' && <label>Full name<input name="name" autoComplete="name" required
          maxLength={150} value={name} onChange={e => setName(e.target.value)} /></label>}
        {(login || step === 'signup') && <label>Email<input type="email" name="email" required
          autoComplete="email" maxLength={150} value={email} onChange={e => setEmail(e.target.value)} /></label>}
        {step === 'verify' && <>
          {terminalCode ? <p>Local development mode is on. No email was sent. Find the six-digit code for <strong>{email}</strong> in the terminal running Django. It expires in 10 minutes.</p>
            : <p>Enter the six-digit code sent to <strong>{email}</strong>. Check Spam if needed. It expires in 10 minutes.</p>}
          <label>Verification code<input name="code" inputMode="numeric" autoComplete="one-time-code"
            pattern="[0-9]{6}" maxLength={6} required /></label>
        </>}
        {step === 'password' && <p>Use at least eight characters, including a letter. Avoid common passwords.</p>}
        {(login || step === 'password') && <label>Password<input name="password" type="password"
          required minLength={login ? 1 : 8} autoComplete={login ? 'current-password' : 'new-password'} /></label>}
        {message && <p role="status">{message}</p>}
        <button disabled={busy} type="submit">{busy ? 'Please wait…' : labels[step]}</button>
      </form>
      {step === 'verify' && <button disabled={busy} onClick={e => submit(e, 'signup')}>{terminalCode ? 'Generate new code' : 'Resend code'}</button>}
      {['verify','password'].includes(step) && <button disabled={busy} onClick={() => change('signup')}>Start over</button>}
    </section>
  </div>
}
