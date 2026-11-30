import { protocolVersion } from '../../protocol/index';

export interface Session {
  apiKey: string;
  session: string;
  role?: string;
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function origin() {
  return new URL(String(import.meta.env.VITE_ATLAS_CORE_BASE_URL || location.origin));
}

export function coreUrl(path: string) {
  return new URL(path, origin());
}

function storageKey() {
  return 'atlas.session:' + origin().origin;
}

export function readSession(): Session | undefined {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(storageKey()) ?? 'null');
    if (!object(value) || typeof value.apiKey !== 'string' ||
      typeof value.session !== 'string' || !value.apiKey || !value.session) return;
    return { apiKey: value.apiKey, session: value.session,
      ...(typeof value.role === 'string' ? { role: value.role } : {}) };
  } catch {
    return;
  }
}

export function saveSession(session: Session) {
  sessionStorage.setItem(storageKey(), JSON.stringify(session));
}

export function clearSession() {
  sessionStorage.removeItem(storageKey());
}

export function coreHeaders(session?: Session | null): Headers {
  const headers = new Headers({ 'Atlas-Protocol-Version': protocolVersion });
  if (session) {
    headers.set('Authorization', 'Bearer ' + session.apiKey);
    headers.set('x-atlas-session', session.session);
  }
  return headers;
}

export function coreFetch(path: string, init: RequestInit = {}, session: Session | null | undefined = readSession()) {
  const headers = coreHeaders(session);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  return fetch(coreUrl(path), { ...init, headers });
}

async function ticket(session: Session | null | undefined = readSession()) {
  return coreFetch('/events/tickets', { method: 'POST' }, session);
}

export async function isOpenRun() {
  const response = await ticket(null);
  if (response.status !== 201 && response.status !== 401) throw new Error('Core unavailable (' + response.status + ')');
  return response.status === 201;
}

export async function hasSession(session: Session) {
  const response = await ticket(session);
  if (response.status !== 201 && response.status !== 401 && response.status !== 403) throw new Error('Core unavailable (' + response.status + ')');
  return response.status === 201;
}

export async function login(apiKey: string, username: string, password: string): Promise<Session> {
  const response = await coreFetch('/login', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password })
  }, null);
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok || !object(body) || typeof body.session !== 'string') {
    throw new Error(response.status === 401 ? 'Invalid API key, username, or password' : 'Core rejected the login');
  }
  return { apiKey, session: body.session, ...(typeof body.role === 'string' ? { role: body.role } : {}) };
}

export async function signOut(next = '/map') {
  const session = readSession();
  if (session) {
    try {
      await coreFetch('/logout', { method: 'POST', signal: AbortSignal.timeout(4000) }, session);
    } catch { /* Clear this tab's credentials even when Core is unreachable. */ }
  }
  redirectToLogin(next);
}

export function redirectToLogin(next = location.pathname + location.search + location.hash) {
  clearSession();
  const destination = '/login?next=' + encodeURIComponent(next);
  if (location.pathname === '/login') history.replaceState(null, '', destination);
  else location.assign(destination);
}
