import { useRequestFetch } from '#app';

export const useAuthStore = defineStore('Auth', () => {
  const { data: userData, refresh: update } = useFetch('/api/session', {
    method: 'get',
  });

  async function getSession() {
    try {
      // MUST be a fresh request, not useFetch: the key-based data cache of
      // useFetch can hand back the PRE-LOGIN (null) result during the SPA
      // navigation right after a successful login POST. The middleware then
      // bounced back to /login — "Sign In does nothing" (incident 2026-12-03,
      // surfaced after the Nuxt update; v15.2.0 tolerated the old behavior).
      // useRequestFetch (not $fetch): during SSR it forwards the incoming
      // request's Cookie header to /api/session — plain $fetch would lose
      // the session on server-rendered navigations (F5 on / -> /login).
      const requestFetch = useRequestFetch();
      const fresh = await requestFetch('/api/session');
      // Keep the shared state in sync: header/menu permission rendering and
      // admin links read userData; a stale null hid the admin UI for a
      // logged-in admin ("администратора вообще нет").
      userData.value = fresh;
      return fresh;
    } catch {
      return null;
    }
  }

  return { userData, update, getSession };
});
