// Test helpers: create the Admin on a fresh data folder and send its login
// cookie with every request to that server.

export const ADMIN = { name: 'Parent', email: 'parent@example.com', password: 'parent-pass-1' };

/** Logs in (creating the Admin first if needed) and returns the cookie. */
export async function login(base, who = ADMIN) {
  if (who === ADMIN) {
    const r = await fetch(`${base}/setup`, {
      method: 'POST',
      body: new URLSearchParams({ ...who, password2: who.password }),
      redirect: 'manual',
    });
    const c = r.headers.get('set-cookie');
    if (c) return c.split(';')[0];
  }
  const r = await fetch(`${base}/login`, { method: 'POST', body: new URLSearchParams({ email: who.email, password: who.password }), redirect: 'manual' });
  const c = r.headers.get('set-cookie');
  if (!c) throw new Error(`login failed for ${who.email} (${r.status})`);
  return c.split(';')[0];
}

/** From now on, requests to `base` carry this cookie (unless they set their own). */
export function useCookie(base, cookie) {
  const original = globalThis.__owntubeFetch || globalThis.fetch;
  globalThis.__owntubeFetch = original;
  const cookies = (globalThis.__owntubeCookies ||= new Map());
  cookies.set(base, cookie);
  globalThis.fetch = (url, init = {}) => {
    const b = [...cookies.keys()].find((k) => String(url).startsWith(k));
    if (b) {
      const headers = new Headers(init.headers);
      if (!headers.has('cookie')) headers.set('cookie', cookies.get(b));
      init = { ...init, headers };
    }
    return original(url, init);
  };
}

export async function loginAsAdmin(base) {
  useCookie(base, await login(base));
}
