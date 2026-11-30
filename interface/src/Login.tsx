import { FormEvent, useState } from 'react';
import { login, saveSession } from './auth';

export function Login({ next, onAuthenticated }: { next: string; onAuthenticated: () => void }) {
  const [apiKey, setApiKey] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      saveSession(await login(apiKey.trim(), username.trim(), password));
      history.replaceState(null, '', next);
      onAuthenticated();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : 'Core rejected the login');
    } finally {
      setBusy(false);
    }
  }
  return <main className="login-shell">
    <form className="login-panel" onSubmit={submit}>
      <strong className="login-mark">ΛTLAS</strong>
      <h1>Sign in to Core</h1>
      <p>Use the Operator account and program key supplied by the Core administrator.</p>
      <label>API key<input type="password" value={apiKey} onChange={event => setApiKey(event.target.value)} autoComplete="off" required /></label>
      <label>Username<input value={username} onChange={event => setUsername(event.target.value)} autoComplete="username" required /></label>
      <label>Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} autoComplete="current-password" required /></label>
      {error && <p className="login-error" role="alert">{error}</p>}
      <button className="login-submit" type="submit" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    </form>
  </main>;
}
