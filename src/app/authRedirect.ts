/**
 * Supabase PKCE email links (confirm sign-up, reset password) come back as `?auth=<kind>&code=…`.
 * The query string never collides with the hash router. `auth` is ours: set in authRedirectUrl.
 */
export type AuthLink = 'signup' | 'recovery';
export type AuthRedirect = { kind: AuthLink; code: string } | { kind: 'error'; link: AuthLink; description: string };

export function parseAuthRedirect(search: string): AuthRedirect | null {
  const p = new URLSearchParams(search);
  const kind = p.get('auth');
  if (kind !== 'signup' && kind !== 'recovery') return null;
  const error = p.get('error_description') ?? p.get('error');
  if (error) return { kind: 'error', link: kind, description: error };
  const code = p.get('code');
  if (!code) return { kind: 'error', link: kind, description: 'missing code' };
  return { kind, code };
}

/** `base` is origin + pathname of the app, e.g. `https://tameio.app/`. */
export function authRedirectUrl(base: string, kind: AuthLink): string {
  return `${base}?auth=${kind}`;
}
