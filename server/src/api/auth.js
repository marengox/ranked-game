// Sign-in and sign-out: OAuth redirects, the callback, the dev login (loopback only), and the sign-in page's options.
import { HttpError, cookie, safeNext } from '../http/util.js';
import { readSettings } from '../core/settings.js';
import { isSetupComplete, checkSetupToken } from '../core/setup.js';
import { createSession, deleteSession, readSession, SESSION_COOKIE, SESSION_TTL_MS } from '../core/sessions.js';
import { attachIdentity, signIn, normalizeEmail } from '../core/users.js';
import { PROVIDERS, callbackUrl, startAuthorization, completeAuthorization, OAuthError } from '../auth/oauth.js';
import { providerCredentials, signInOptions } from '../auth/providers.js';

const STATE_COOKIE = 'ranked_oauth';
const STATE_TTL_MS = 10 * 60 * 1000;

async function startSession(ctx, user) {
  const token = await createSession(ctx.db, user.id);
  ctx.setCookie(cookie(SESSION_COOKIE, token, { maxAgeMs: SESSION_TTL_MS, secure: ctx.config.secure }));
}

const landing = (user) => (user.role === 'admin' ? '/admin' : '/me');

export const authRoutes = [
  {
    method: 'GET', path: '/api/auth/options', auth: 'none',
    async handler(ctx) {
      const settings = await readSettings(ctx.db);
      return {
        companyName: settings['company.name'],
        providers: await signInOptions(ctx.db, ctx.keys),
        devLogin: ctx.config.devLogin,
        setupComplete: await isSetupComplete(ctx.db),
      };
    },
  },
  {
    method: 'GET', path: '/auth/login/:provider', auth: 'none',
    async handler(ctx) {
      const { provider } = ctx.params;
      const setup = ctx.url.searchParams.get('setup');
      // ?link=1: a signed-in member proves they own an account at this provider (to link it to a connector), without
      // switching sessions. The provider needs a client, not to be offered as a sign-in method.
      const linkUser = ctx.url.searchParams.get('link') === '1' ? await readSession(ctx.db, ctx.cookies[SESSION_COOKIE]) : null;
      if (ctx.url.searchParams.get('link') === '1' && !linkUser) return ctx.redirect('/login?next=%2Fme%2Fconnections');
      const creds = await providerCredentials(ctx.db, ctx.keys, provider);
      if (linkUser && !creds) return ctx.redirect('/me/connections?error=connector_not_configured');
      if (!creds || (!creds.enabled && !setup && !linkUser)) return ctx.redirect('/login?error=provider_unavailable');
      if (setup && !(await checkSetupToken(ctx.db, setup))) return ctx.redirect('/login?error=setup_link_invalid');
      const redirectUri = callbackUrl(ctx.config.appUrl, provider);
      const { url, state, verifier } = startAuthorization(provider, { clientId: creds.clientId, redirectUri });
      const next = safeNext(ctx.url.searchParams.get('next'), '');
      const link = linkUser ? linkUser.id : null;
      ctx.setCookie(cookie(STATE_COOKIE, ctx.keys.sign({ provider, state, verifier, next, setup, link }, STATE_TTL_MS), { maxAgeMs: STATE_TTL_MS, path: '/auth', secure: ctx.config.secure }));
      return ctx.redirect(url);
    },
  },
  {
    method: 'GET', path: '/auth/callback/:provider', auth: 'none',
    async handler(ctx) {
      const { provider } = ctx.params;
      const saved = ctx.keys.verify(ctx.cookies[STATE_COOKIE]);
      // A sign-in started from the setup link goes back to the setup wizard (the link still works until an admin exists),
      // not to /login, which sends an unfinished install to the landing page and loses both the error and the link.
      const fail = (code) => {
        ctx.setCookie(cookie(STATE_COOKIE, '', { maxAgeMs: 0, path: '/auth', secure: ctx.config.secure }));
        const setup = saved?.setup;
        if (saved?.link) return ctx.redirect(`/me/connections?error=${encodeURIComponent(code)}`);
        return ctx.redirect(setup ? `/setup?token=${encodeURIComponent(setup)}&error=${encodeURIComponent(code)}` : `/login?error=${encodeURIComponent(code)}`);
      };
      if (!PROVIDERS[provider]) return fail('provider_unavailable');
      const state = ctx.url.searchParams.get('state');
      if (!saved || saved.provider !== provider || !state || saved.state !== state) return fail('state_mismatch');
      if (ctx.url.searchParams.get('error')) return fail('cancelled');
      const code = ctx.url.searchParams.get('code');
      if (!code) return fail('cancelled');
      const creds = await providerCredentials(ctx.db, ctx.keys, provider);
      if (!creds) return fail('provider_unavailable');
      let profile;
      try {
        profile = await completeAuthorization(provider, { ...creds, redirectUri: callbackUrl(ctx.config.appUrl, provider), code, verifier: saved.verifier }, ctx.fetch);
      } catch (error) {
        ctx.log('oauth_failed', { provider, error: error.message });
        return fail(error instanceof OAuthError ? error.code : 'provider_error');
      }
      if (saved.link) {
        // Only for the member who started it, still signed in: the verified account joins their identities.
        const user = await readSession(ctx.db, ctx.cookies[SESSION_COOKIE]);
        if (!user || user.id !== saved.link) return fail('state_mismatch');
        const attached = await attachIdentity(ctx.db, user, { provider, subject: profile.subject, email: profile.email });
        if (attached.denied) { ctx.log('identity_link_denied', { provider, user: user.id, reason: attached.denied }); return fail(attached.denied); }
        ctx.setCookie(cookie(STATE_COOKIE, '', { maxAgeMs: 0, path: '/auth', secure: ctx.config.secure }));
        ctx.log('identity_verified', { provider, user: user.id });
        return ctx.redirect(`/me/connections?verified=${encodeURIComponent(provider)}`);
      }
      const result = await signIn(ctx.db, { provider, ...profile }, { setupToken: saved.setup || null });
      if (result.denied) {
        ctx.log('sign_in_denied', { provider, reason: result.denied });
        return fail(result.denied);
      }
      ctx.setCookie(cookie(STATE_COOKIE, '', { maxAgeMs: 0, path: '/auth', secure: ctx.config.secure }));
      await startSession(ctx, result.user);
      ctx.log('signed_in', { provider, user: result.user.id });
      return ctx.redirect(saved.next || landing(result.user));
    },
  },
  {
    method: 'POST', path: '/api/auth/dev', auth: 'none',
    async handler(ctx) {
      if (!ctx.config.devLogin) throw new HttpError(404, 'not_found', 'Not found');
      const body = await ctx.body();
      const email = normalizeEmail(body.email);
      const result = await signIn(ctx.db, { provider: 'dev', subject: email, email, name: body.name || null }, { setupToken: body.setup || null });
      if (result.denied) throw new HttpError(403, result.denied, `Sign-in refused: ${result.denied}`);
      await startSession(ctx, result.user);
      return { ok: true, redirect: landing(result.user) };
    },
  },
  {
    method: 'POST', path: '/api/auth/logout', auth: 'none',
    async handler(ctx) {
      await deleteSession(ctx.db, ctx.cookies[SESSION_COOKIE]);
      ctx.setCookie(cookie(SESSION_COOKIE, '', { maxAgeMs: 0, secure: ctx.config.secure }));
      return { ok: true };
    },
  },
];
