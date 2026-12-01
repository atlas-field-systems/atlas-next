import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import App from './App';
import SymbolPreview from './SymbolPreview';
import { Login } from './Login';
import { clearSession, coreFetch, hasSession, isOpenRun, readSession, signOut } from './auth';
import './styles.css';

const root = document.getElementById('root');
function nextPath() {
  if (location.pathname === '/map') return '/map' + location.search + location.hash;
  const candidate = new URLSearchParams(location.search).get('next');
  if (candidate) {
    try {
      const url = new URL(candidate, location.origin);
      if (url.origin === location.origin && url.pathname === '/map') return '/map' + url.search + url.hash;
    } catch { /* Use the default map route. */ }
  }
  return '/map';
}

function showLogin(next: string) {
  const destination = '/login?next=' + encodeURIComponent(next);
  if (location.pathname !== '/login' || location.search !== destination.slice('/login'.length))
    history.replaceState(null, '', destination);
}

function AuthGate() {
  const [state, setState] = useState<'checking' | 'reconnecting' | 'open' | 'authenticated' | 'login'>('checking');
  const [isAdmin, setAdmin] = useState(() => readSession()?.role === 'Admin');
  useEffect(() => {
    let active = true;
    let retry: ReturnType<typeof setTimeout>;
    async function connect() {
      try {
        const open = await isOpenRun();
        const stored = readSession();
        const authenticated = !open && stored && await hasSession(stored);
        if (!active) return;
        const next = nextPath();
        if (open || authenticated) {
          if (open && stored) clearSession();
          if (location.pathname === '/login') history.replaceState(null, '', next);
          setState(open ? 'open' : 'authenticated');
        } else {
          clearSession();
          showLogin(next);
          setState('login');
        }
      } catch {
        if (active) {
          setState('reconnecting');
          retry = setTimeout(connect, 1500);
        }
      }
    }
    void connect();
    return () => { active = false; clearTimeout(retry); };
  }, []);
  useEffect(() => {
    if (state !== 'authenticated') return;
    const controller = new AbortController();
    async function refreshRole() {
      if (document.hidden) return;
      try {
        const response = await coreFetch('/admin/operating-area', {
          cache: 'no-store', signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)])
        });
        if (!controller.signal.aborted && (response.status === 200 || response.status === 403))
          setAdmin(response.ok);
      } catch { /* Keep the last confirmed role if Core is unreachable. */ }
    }
    void refreshRole();
    const timer = setInterval(refreshRole, 10_000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [state]);
  if (state === 'checking' || state === 'reconnecting')
    return <main className="login-shell"><p role="status">{state === 'checking' ? 'Connecting to Core…' : 'Reconnecting to Core…'}</p></main>;
  if (state === 'login') return <Login next={nextPath()} onAuthenticated={() => {
    setAdmin(readSession()?.role === 'Admin');
    setState('authenticated');
  }} />;
  return Boolean(import.meta.env.ATLAS_SIMULATION) && new URLSearchParams(location.search).has('symbols') ? <SymbolPreview /> :
    <App isAdmin={state === 'open' || isAdmin}
      onSignOut={state === 'authenticated' ? () => signOut(nextPath()) : undefined} />;
}

if (root) {
  if (location.pathname === '/') history.replaceState(null, '', '/map' + location.search + location.hash);
  createRoot(root).render(location.pathname === '/map' || location.pathname === '/login' ? <AuthGate /> : <a href="/map">Open Atlas map</a>);
}
