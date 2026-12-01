import { EngineError } from '@pigeongram/backend-services/session/errors';
import { accessAuth } from '@rexezuge/http/hono';
import type { FamilyMiddleware } from '@rexezuge/http/hono';

interface AccessConfiguration {
  teamDomain: string;
  audience: string;
}

/**
The environments in which `ACCESS_DEV_BYPASS` may take effect.

An **allow-list**, never `!== 'production'`: a deny-list would switch the bypass
on for `staging`, for a misspelled `prodcution` and for a deployment that sets no
`ENVIRONMENT` at all. The deployment template pins `ENVIRONMENT` to
`production`, and `.dev.vars.example` sets `development`.
*/
const BYPASS_ENVIRONMENTS: ReadonlySet<string> = new Set(['development', 'dev', 'local', 'test']);

/**
The deployment's Access application, or `null` when it is unusable.

`TEAM_DOMAIN` is normalized to its https origin so a trailing slash cannot
make the issuer comparison fail; a path, query or non-https scheme is a
configuration error rather than something to silently drop. A comma-joined
audience is refused here too: the verifier would fail it with a message that
reads like a bad signature and sends an operator looking at their keys.
*/
export function readAccessConfiguration(env: Env): AccessConfiguration | null {
  const rawTeamDomain = (env.TEAM_DOMAIN ?? '').trim();
  const audience = (env.POLICY_AUD ?? '').trim();
  if (!rawTeamDomain || !audience || audience.includes(',')) return null;

  let url: URL;
  try {
    url = new URL(rawTeamDomain);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash) return null;

  return { teamDomain: url.origin, audience };
}

function bypassRequested(env: Env): boolean {
  return env.ACCESS_DEV_BYPASS === 'true';
}

/**
Whether the development bypass is in force: asked for **and** in an
environment that is allowed to honour it.
*/
export function isBypassAllowed(env: Env): boolean {
  // The generated `Env` types the template's `ENVIRONMENT` as the literal "production"; a deployment may set anything.
  const environment: string = env.ENVIRONMENT ?? '';
  return bypassRequested(env) && BYPASS_ENVIRONMENTS.has(environment.trim().toLowerCase());
}

/**
The kit's Cloudflare Access verification for `/user/*`.

The Access application in front of the Pages project is the allowlist, so the
verified address is not mapped to an account: this deployment is single-user and
`resolveUserId` only gives the kit a non-empty identity to publish (and to key the
rate limiter on). The kit owns the rest: the signature, issuer, audience and
expiry, the `email_verified` refusal and the single 401 message.
*/
export function userAccessAuth(): FamilyMiddleware<Env> {
  return accessAuth<Env>({
    teamDomain: (env) => readAccessConfiguration(env)?.teamDomain,
    policyAud: (env) => readAccessConfiguration(env)?.audience,
    devBypass: (env) => ({ allowed: isBypassAllowed(env), email: env.ACCESS_DEV_EMAIL }),
    resolveUserId: (email) => Promise.resolve(email),
  });
}

let warnedAboutBypass = false;

/**
Fail closed, loudly, before any request is authenticated.

A deployment with no usable `TEAM_DOMAIN`/`POLICY_AUD` answers
`503 access_config` rather than running unauthenticated, and a deployment that
carries `ACCESS_DEV_BYPASS` outside a local environment does the same: the var is
a local-development affordance, and honouring it anywhere else would hand every
request the dev identity. The kit would also fail these requests (a 401), but a
503 names the operator's mistake instead of looking like a signed-out caller.
*/
export const accessConfigurationGuard: FamilyMiddleware<Env> = async (c, next) => {
  if (bypassRequested(c.env) && !isBypassAllowed(c.env)) {
    c.get('logger').error('access.bypass_outside_development');
    throw new EngineError('ACCESS_DEV_BYPASS must not be enabled outside local development', 503, 'access_config');
  }

  if (isBypassAllowed(c.env)) {
    if (!warnedAboutBypass) {
      warnedAboutBypass = true;
      c.get('logger').warn('access.bypass_enabled');
    }
    return next();
  }

  if (readAccessConfiguration(c.env) === null) {
    c.get('logger').error('access.config_missing');
    throw new EngineError('Cloudflare Access verification is not configured', 503, 'access_config');
  }

  return next();
};
