// Teacher sign-in: the OpenID Connect authorization code flow with PKCE, a
// nonce, and signed state, so the pages load no script from Google.
import { CLASS_TIMES } from '../../shared/classProtocol';
import { base64url, fromBase64url, randomToken, sameText, signJson, verifyJson } from './crypto';
import { clearCookie, fail, parseCookies, redirect, setCookie, splitList, type Ctx } from './http';
import { createSession, TEACHER_COOKIE, teacherAllowed } from './sessions';

export const GOOGLE_AUTHORIZE = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const OAUTH_COOKIE = 'mc_oauth';

type OAuthState = { state: string; nonce: string; verifier: string; returnTo: string; expiresAt: number };

const callbackUrl = (ctx: Ctx) => `${ctx.url.origin}${ctx.prefix}/teacher/callback`;
const teacherPage = (ctx: Ctx) => `${ctx.siteBase}class/`;
/** Only the teacher page (and its subpaths) may receive the signed-in browser. */
const safeReturn = (ctx: Ctx, value: string | null) =>
  value && value.startsWith(teacherPage(ctx)) && !value.includes('//') && !/[\\\s]/.test(value) ? value : teacherPage(ctx);
const oauthPath = (ctx: Ctx) => `${ctx.prefix}/teacher`;

export const startTeacherLogin = async (ctx: Ctx) => {
  if (!splitList(ctx.env.ALLOWED_ORIGINS).includes(ctx.url.origin)) return fail('origin_denied', 'Open the teacher page from MotionCraft.', 403);
  const verifier = randomToken(ctx.deps.random, 32);
  const state: OAuthState = {
    state: randomToken(ctx.deps.random, 16), nonce: randomToken(ctx.deps.random, 16), verifier,
    returnTo: safeReturn(ctx, ctx.url.searchParams.get('return')), expiresAt: ctx.deps.now + CLASS_TIMES.oauthStateMs,
  };
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const location = new URL(GOOGLE_AUTHORIZE);
  location.search = new URLSearchParams({
    client_id: ctx.env.GOOGLE_CLIENT_ID, redirect_uri: callbackUrl(ctx), response_type: 'code',
    scope: 'openid email profile', state: state.state, nonce: state.nonce,
    code_challenge: challenge, code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  const signed = await signJson(ctx.env.CLASS_SECRET, 'oauth', state);
  return redirect(location.toString(), [setCookie(ctx, OAUTH_COOKIE, signed, CLASS_TIMES.oauthStateMs / 1000, oauthPath(ctx))]);
};

const claims = (idToken: string): Record<string, unknown> | null => {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  try { return JSON.parse(new TextDecoder().decode(fromBase64url(parts[1]))) as Record<string, unknown>; } catch { return null; }
};

/** Back on the teacher page with `?signin=<reason>` whenever sign-in does not complete. */
const back = (ctx: Ctx, reason: string, returnTo = teacherPage(ctx)) =>
  redirect(`${returnTo}${returnTo.includes('?') ? '&' : '?'}signin=${reason}`, [clearCookie(ctx, OAUTH_COOKIE, oauthPath(ctx))]);

export const finishTeacherLogin = async (ctx: Ctx) => {
  const cookie = parseCookies(ctx.request.headers.get('Cookie'))[OAUTH_COOKIE];
  const saved = cookie ? await verifyJson<OAuthState>(ctx.env.CLASS_SECRET, 'oauth', cookie) : null;
  const state = ctx.url.searchParams.get('state') ?? '';
  const code = ctx.url.searchParams.get('code');
  if (!saved || saved.expiresAt < ctx.deps.now || !sameText(saved.state, state)) return back(ctx, 'expired');
  if (!code || ctx.url.searchParams.get('error')) return back(ctx, 'cancelled', saved.returnTo);
  let token: Response;
  try {
    token = await ctx.deps.fetch(GOOGLE_TOKEN, {
      method: 'POST', redirect: 'manual',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({
        code, client_id: ctx.env.GOOGLE_CLIENT_ID, client_secret: ctx.env.GOOGLE_CLIENT_SECRET,
        redirect_uri: callbackUrl(ctx), grant_type: 'authorization_code', code_verifier: saved.verifier,
      }).toString(),
    });
  } catch {
    return back(ctx, 'unavailable', saved.returnTo);
  }
  if (token.status !== 200) return back(ctx, 'rejected', saved.returnTo);
  const body = await token.json().catch(() => null) as { id_token?: unknown } | null;
  // The ID token came straight from Google's token endpoint over TLS, which
  // OpenID Connect Core 3.1.3.7 accepts in place of a signature check.
  const idClaims = typeof body?.id_token === 'string' ? claims(body.id_token) : null;
  const audience = idClaims?.aud;
  if (!idClaims || !GOOGLE_ISSUERS.includes(String(idClaims.iss)) ||
    !(audience === ctx.env.GOOGLE_CLIENT_ID || (Array.isArray(audience) && audience.length === 1 && audience[0] === ctx.env.GOOGLE_CLIENT_ID)) ||
    typeof idClaims.exp !== 'number' || idClaims.exp * 1000 < ctx.deps.now ||
    typeof idClaims.nonce !== 'string' || !sameText(idClaims.nonce, saved.nonce) ||
    typeof idClaims.sub !== 'string' || !idClaims.sub || typeof idClaims.email !== 'string' || idClaims.email_verified !== true) {
    return back(ctx, 'rejected', saved.returnTo);
  }
  const email = idClaims.email.toLowerCase();
  if (!teacherAllowed(ctx.env.TEACHER_ALLOWLIST, email)) return back(ctx, 'not-allowed', saved.returnTo);
  const name = (typeof idClaims.name === 'string' && idClaims.name.trim() ? idClaims.name.trim() : email).slice(0, 120);
  const existing = await ctx.env.DB.prepare('SELECT id FROM teachers WHERE google_sub = ?').bind(idClaims.sub).first<{ id: string }>();
  const teacherId = existing?.id ?? ctx.deps.uuid();
  await ctx.env.DB.prepare(`INSERT INTO teachers (id, google_sub, email, name, created_at, last_login_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name, last_login_at = excluded.last_login_at`)
    .bind(teacherId, idClaims.sub, email, name, ctx.deps.now, ctx.deps.now).run();
  const session = await createSession(ctx, {
    kind: 'teacher', subjectId: teacherId, classId: null, cardRound: null, deviceKind: 'browser', lifetimeMs: CLASS_TIMES.teacherSessionMs,
  });
  return redirect(saved.returnTo, [
    clearCookie(ctx, OAUTH_COOKIE, oauthPath(ctx)),
    setCookie(ctx, TEACHER_COOKIE, session, CLASS_TIMES.teacherSessionMs / 1000),
  ]);
};

