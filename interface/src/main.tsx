import { createRoot } from 'react-dom/client';
import { useEffect, useState } from 'react';
import App from './App';
import SymbolPreview from './SymbolPreview';
import { Login } from './Login';
import { clearSession, hasSession, isOpenRun, readSession, signOut } from './auth';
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
  if (state === 'checking' || state === 'reconnecting')
    return <main className="login-shell"><p role="status">{state === 'checking' ? 'Connecting to Core…' : 'Reconnecting to Core…'}</p></main>;
  if (state === 'login') return <Login next={nextPath()} onAuthenticated={() => setState('authenticated')} />;
  return Boolean(import.meta.env.ATLAS_SIMULATION) && new URLSearchParams(location.search).has('symbols') ? <SymbolPreview /> :
    <App isAdmin={state === 'open' || readSession()?.role === 'Admin'}
      onSignOut={state === 'authenticated' ? () => signOut(nextPath()) : undefined} />;
}

if (root) {
  const app = createRoot(root);
  const mobileBrowser = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  const multiTouch = navigator.maxTouchPoints > 1;
  const iPadDesktopMode = multiTouch && /Macintosh/.test(navigator.userAgent);
  // Chrome on Android uses a Linux user agent in desktop mode and still exposes the Contact Picker.
  const androidDesktopMode = multiTouch && /Linux/.test(navigator.userAgent) && 'contacts' in navigator;
  const touchOnly = matchMedia('(any-pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
  if (mobileBrowser || iPadDesktopMode || androidDesktopMode || touchOnly) {
    app.render(<main className="login-shell"><h1>Open Atlas on a laptop</h1></main>);
  } else {
    if (location.pathname === '/') history.replaceState(null, '', '/map' + location.search + location.hash);
    app.render(location.pathname === '/map' || location.pathname === '/login' ? <AuthGate /> : <a href="/map">Open Atlas map</a>);
  }
}
