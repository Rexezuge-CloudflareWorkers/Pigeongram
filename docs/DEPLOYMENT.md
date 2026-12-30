# Deployment

This guide covers deploying a Pigeongram instance to Cloudflare. Each deployment owns its domain, Cloudflare account,
Telegram API credentials, Access policy, and optional Android signing key.

## What you need

- A Cloudflare account with Workers, Pages, and Durable Objects available
- A Pages domain (a custom domain is recommended for production)
- Telegram `api_id` and `api_hash` from <https://my.telegram.org> → **API development tools**
- A Cloudflare API token and account ID for GitHub Actions
- A Cloudflare Access application protecting `/user*`

The Access application must be a self-hosted application on the Pages hostname and must be path-scoped to `/user*`.
The public intro, static assets, `/api/health`, and the PWA files must remain public. Do not point Access at the Worker
directly: the application uses WebSockets, which require the Pages-to-Worker service binding.

## GitHub configuration

Set these repository secrets:

| Secret                                  | Purpose                                                                                             |
| --------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`                  | Deploys Workers and Pages                                                                           |
| `CLOUDFLARE_ACCOUNT_ID`                 | Selects the Cloudflare account                                                                      |
| `TELEGRAM_API_ID` / `TELEGRAM_API_HASH` | Optional Telegram API credentials; CD defaults to `2496` and `8da85b0d5bfe62527e5b244c209159c3`     |
| `VAPID_PRIVATE_KEY`                     | Optional base64url PKCS#8 P-256 key for Web Push; no key means browser notifications are off        |
| `FCM_CLIENT_EMAIL`                      | Optional Firebase service-account email for Android native push; set all three FCM secrets together |
| `FCM_PRIVATE_KEY`                       | Optional Firebase service-account PEM PKCS#8 private key for Android native push                    |
| `FCM_PROJECT_ID`                        | Optional Firebase project id for Android native push                                                |

Set these repository variables:

| Variable                                                                                                                      | Purpose                                                             |
| ----------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `CLOUDFLARE_PAGES_PROJECT_NAME`                                                                                               | Optional Pages project name                                         |
| `VITE_APP_NAME` / `VITE_APP_SHORT_NAME`                                                                                       | Optional product and launcher names                                 |
| `WRANGLER_VARS_PATCH_JSON`                                                                                                    | Deployment values such as `TEAM_DOMAIN` and `POLICY_AUD`            |
| `VITE_VAPID_PUBLIC_KEY`                                                                                                       | Public VAPID point paired with the secret above                     |
| `ANDROID_PACKAGE_ID` / `ANDROID_CERT_SHA256`                                                                                  | Optional Android identity; also emits the Pages App Links statement |
| `ANDROID_FIREBASE_APPLICATION_ID` / `ANDROID_FIREBASE_API_KEY` / `ANDROID_FIREBASE_PROJECT_ID` / `ANDROID_FIREBASE_SENDER_ID` | Optional Android FCM client config, all four together               |

Generate a deployment's VAPID pair with `pnpm run generate:vapid`, then set the public value as
`VITE_VAPID_PUBLIC_KEY` and the private value as the `VAPID_PRIVATE_KEY` secret. Both halves must be from the same run:
changing either invalidates every browser subscription, so the reader has to turn notifications on again. Notifications
are optional — an absent private key simply disables delivery, and the SPA hides the toggle when no public key was
inlined at build time. `VAPID_SUBJECT` (a contact URL) can be supplied through `WRANGLER_VARS_PATCH_JSON`; without it
the engine uses a generic address.

Android native push is optional and shares `engine_push_subscriptions` with browser Web Push. Set the three
`FCM_*` repository secrets to enable the Worker's FCM v1 sender; all three are required together, while leaving them
unset keeps browser Web Push working and makes the Android notification switch report unconfigured. The Android client
needs the four `ANDROID_FIREBASE_*` repository variables at build time so it can initialize Firebase without a
`google-services.json`; they are public client identifiers, not secrets. The service account key stays in the Worker,
never in the APK.

If `ANDROID_PACKAGE_ID` and `ANDROID_CERT_SHA256` are set, Continuous Deployment passes them to the Pages build as
`VITE_ANDROID_PACKAGE_ID` and `VITE_ANDROID_CERT_SHA256`, which emits `/.well-known/assetlinks.json` for Android App
Links. Both must be set together; a deployment without an Android app emits no statement. See
[ANDROID.md](ANDROID.md) for the signing-key and Play App Signing details.

The Access variables are public configuration, not secrets:

```json
{
  "TEAM_DOMAIN": "https://<team>.cloudflareaccess.com",
  "POLICY_AUD": "<application-aud-tag>"
}
```

`TEAM_DOMAIN` is found in **Zero Trust → Settings**. `POLICY_AUD` is the Access application's **Application Audience
(AUD) Tag** under **Zero Trust → Access controls → Applications → the Pages application → Additional settings**.

The worker's CSRF check (the kit's origin guard) trusts the forwarded request's own origin, so a normal Pages-to-Worker
service-binding call needs no extra variable. `PAGES_ORIGIN` (and the comma-separated `ALLOWED_ORIGINS`) exist for a proxy
that rewrites the request URL, such as a preview deployment on a second hostname. The `Host` header is **not** trusted, and
a mutation that the browser declares cross-site (`Sec-Fetch-Site`) or that carries neither `Origin` nor `Referer` is refused.
A non-browser caller of `/user/*` (a script) must send `Origin`, `Content-Type: application/json` and, for a body-less
`POST`, `Content-Length: 0`.

`ENVIRONMENT` must stay `production` (the template pins it). `ACCESS_DEV_BYPASS` is honoured only for `development`, `dev`,
`local` and `test`; with any other value, or none, `/user/*` answers `503 access_config`.

`/user/*` carries two independent per-minute budgets, keyed per client. `RATE_LIMIT_PER_MINUTE` (default 120) covers the
account plane — RPC, login, state, uploads and the socket upgrade. `MEDIA_RATE_LIMIT_PER_MINUTE` (default 600) covers
`GET /user/file` and `GET /user/avatar`; those are one-per-avatar and one-per-byte-range, so a single budget over both
would answer normal browsing with `429 RateLimited`. Both are optional and can be supplied through
`WRANGLER_VARS_PATCH_JSON`:

```json
{
  "TEAM_DOMAIN": "https://<team>.cloudflareaccess.com",
  "POLICY_AUD": "<application-aud-tag>",
  "RATE_LIMIT_PER_MINUTE": "120",
  "MEDIA_RATE_LIMIT_PER_MINUTE": "600"
}
```

Continuous Deployment provisions the runtime secrets on every Worker deploy. Set repository secrets
`TELEGRAM_API_ID` and `TELEGRAM_API_HASH` to override the defaults; otherwise CD uses `2496` and
`8da85b0d5bfe62527e5b244c209159c3`. It also puts the VAPID key and, when all three are present, the FCM service-account
secrets; a partial FCM triple fails the deploy rather than silently mixing transports.

Never set `ACCESS_DEV_BYPASS` on a deployment. It is for local development only, and `ACCESS_DEV_EMAIL` is the
identity it authenticates as; a bypass with no address fails closed.

## First deploy

1. Configure the repository secrets and variables above.
2. Merge to `main`. Continuous Integration runs the checks and the Worker bundle validation.
3. Continuous Deployment deploys the Worker and Pages project after CI succeeds.
4. Confirm the Pages site loads publicly, `/api/health` responds and, when Android App Links are configured,
   `/.well-known/assetlinks.json` names the deployment's package id and certificate.
5. Open the site and choose **Sign In With Cloudflare Access**. After Access, the app shows the Telegram QR login.
6. Monitor the Worker with `pnpm exec wrangler tail` and follow the acceptance checks in
   [the session-engine runbook](SESSION_ENGINE.md).

The Worker is intentionally not publicly routable. Pages Functions call it through the `API_WORKER` service binding.
Account routes live under `/user/*`; only `/api/health` is public.

## CI and deployment workflows

- **Continuous Integration** is a caller of the SDK's `worker-ci.yml`: typecheck, lint, formatting, god files, locales, tests
  with coverage, the SPA build and `rexezuge doctor`, plus two extra gates (dead code, and the worker bundle dry run).
- **Continuous Deployment** sets the Telegram, VAPID and optional FCM secrets, then calls the SDK's `worker-cd.yml` for
  the Worker and Pages. The SPA build reads the `VITE_APP_NAME`, `VITE_APP_SHORT_NAME`, `VITE_VAPID_PUBLIC_KEY` and
  optional `VITE_ANDROID_*` repository values, which the caller passes through worker-cd's `web-build-env` input
  (non-secret `VITE_` keys only). The Pages project is `CLOUDFLARE_PAGES_PROJECT_NAME`, else
  `telegram-web-client-web`. The upstream-sync dispatch type is now `upstream-sync` (it was
  `Upstream Sync Integration` / `Upstream Sync Deployment`).
- **Android Build** is manual and creates a deployment-specific in-app WebView shell with App Links, share, optional
  native FCM notifications and background-call support.
- **Backup Main Branch** is optional and mirrors the repository when its destination secrets are configured.

After the first successful CI run, configure branch protection on `main` with the required checks. The job names are the
reusable workflow's, so copy them from the first run's checks list (the SDK's Format, Lint, Typecheck, Test, God Files,
Locales and Build Web, the Doctor job, and the two Extra Gate jobs); the old **Unit Tests**, **Worker Bundle**,
**Dead Code** and **Build Web App** names no longer exist. Enable
**Allow auto-merge** if Dependabot auto-merge is wanted.

## Android app (optional)

The Android wrapper is a native WebView shell for one deployment; it is not a generic Pigeongram release. Follow the
[Android runbook](ANDROID.md) to choose a package ID, create a signing key, deploy Pages, and run
**Actions → Android Build → Run workflow**.

Build Pages before Android so the live origin serves the SPA the shell loads and the App Links preflight can verify
`/.well-known/assetlinks.json`. Never share a deployment's keystore or install an APK signed for another deployment.

## Troubleshooting

**`/user/*` returns `access_config`.** Check `TEAM_DOMAIN` and `POLICY_AUD`, then redeploy the Worker.

**Access gates the intro or the web manifest.** Change the Access application path from the whole hostname to `/user*`.

**The Android app opens a browser or shows a blank page.** Install the current run's APK and check that the deployment
still serves the origin and manifest; the shell loads them live and never hands navigation to a browser. If the
Android Build preflight complains about `/.well-known/assetlinks.json`, set `ANDROID_PACKAGE_ID` and
`ANDROID_CERT_SHA256`, redeploy Pages, and check the file with `curl`.

For backend wake behavior, bridge methods, and production acceptance checks, see [SESSION_ENGINE.md](SESSION_ENGINE.md).
