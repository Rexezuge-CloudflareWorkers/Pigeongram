# The Android app

The SPA can also be shipped as a **native WebView shell**: a thin Android activity that renders the deployed origin
inside the app. There is no bundled web code — the PWA, its service worker and its updates socket all run in the
app's own WebView, whatever the reader's default browser is. The WebView is scoped to the deployed origin and to
Cloudflare Access (including the identity-provider round trip of an Access login): a link to any other http(s) host
opens in a Chrome Custom Tab over the app instead of navigating the WebView away from the SPA. This is the runbook
for building one **per deployment**.

The shell adds a narrow, origin-scoped set of native seams without exposing a general JavaScript bridge:

- **App Links.** Pages serves `/.well-known/assetlinks.json` for the deployment's package id and signing certificate,
  and the manifest declares verified `https://<host>/chat` links. A chat link opens the app, survives the Access login
  round trip, and lands on the thread.
- **Page channel.** After the hosting-origin page finishes loading, the shell transfers one `WebMessagePort` targeted
  at the deployment's origin (`ShellBridge.java` / `apps/web/src/native-shell.ts`). No `addJavascriptInterface` object
  exists; every frame is JSON over that port and validated by both ends.
- **Sharing.** Message context menus gain Share in the shell: text goes to the Android share sheet; a downloadable file
  is fetched from the deployment's own Access-gated `/user/file` route and handed out through a `FileProvider`. Text
  shared into the app from another app opens a chat picker and lands in the chosen chat's draft.
- **Native notifications.** With optional Firebase client config and Worker FCM secrets, the settings toggle enrolls
  the app's FCM token with an app-generated P-256 key. The Worker sends data-only, encrypted FCM messages and the app
  decrypts and displays them; no Google service account enters the APK.
- **Background calls.** An active call keeps a foreground service and ongoing notification alive while the app is
  backgrounded; its End Call action reaches the page through the same channel. Picture-in-picture is deliberately out
  of scope.
- **Shell polish.** Theme changes paint the Android system bars, and Back first lets Escape close an open overlay
  (menus, dialogs, picker, profile popup) before walking the SPA's own navigation.

## Why every deployment builds its own

The APK bakes in the host, the Android package id and the signing key. Those values belong to one deployment:

- A package id is unique on a device. Two deployments that reuse one collide at install time.
- A signing key is the update authority. An APK signed by somebody else cannot be trusted with your Telegram session.
- The origin receives the Access login and the account traffic. An upstream-signed APK points at the upstream origin.

So this repository does **not** publish a signed APK for everyone. Each deployment forks the repository, sets its own
variables and secrets, and runs **Actions → Android Build → Run workflow**. The workflow uploads the APK, the AAB and
`SHA256SUMS` as run artifacts; it does not attach them to a release and does not need `contents: write`.

## What requires a rebuild

| Change                                                | Rebuild the Android app?                                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| Web UI, API, service worker, chats, calls, uploads    | No — the shell loads the live origin                                          |
| App name, launcher name, launcher icon, theme colours | Yes — baked into the APK                                                      |
| Deployment origin or host                             | Yes — the origin is compiled into the WebView                                 |
| Package id or signing certificate                     | Yes — and the Pages `assetlinks.json` must be redeployed from the same values |
| Signing key                                           | Yes — an update must be signed by the same key                                |
| Native FCM client config (`ANDROID_FIREBASE_*`)       | Yes — it is rendered into the APK                                             |
| Android Gradle plugin, Gradle, target SDK             | Deliberately, usually once a year                                             |
| Access policy, Telegram credentials, account data     | No — server-side                                                              |
| Version name and version code                         | Every build; the workflow renders them                                        |

The web app changes often; the native shell changes rarely. That is why the generated Gradle project is not committed:
the workflow renders it from `android/template/` on each run, so it stays aligned with the pinned toolchain without a
large, stale tree in the repository.

## One-time setup

### 1. Choose the identity

Pick these once; the first two are effectively permanent:

- **Origin** — the production custom domain, for example `https://tg.example.com`. It must be the Access-gated host, not
  the `*.pages.dev` preview host, and it must serve the site at `/`.
- **Package id** — your own reverse-DNS id, for example `com.example.pigeongram`. Do not reuse the upstream
  `com.rexezuge.telegramwebclient`; that is the canonical deployment's id.
- **App name / launcher name** — the name in Android settings and the label under the icon. Keep the launcher name short
  (12 characters or fewer).

### 2. Generate a keystore

Generate it yourself, outside the repository, and keep it out of Git. The same key signs every update to this app. The
`.gitignore` names the common keystore extensions (including the `.b64` form) as a backstop, not as permission to keep a
private key in the checkout.

```bash
keytool -genkeypair -v \
  -keystore release.jks \
  -storetype PKCS12 \
  -alias telegram \
  -keyalg RSA -keysize 2048 -validity 10000 \
  -dname "CN=Your Name, OU=Pigeongram, O=Your Org, L=City, ST=State, C=US"
```

`keytool` prompts for the store and key passwords. PKCS12 normally uses the same password for both. Back the file up;
losing it means you cannot update the installed app unless Play App Signing can reset your upload key.

Base64-encode it for the secret, again outside the repository:

```bash
base64 -w0 release.jks > release.jks.b64
```

On macOS, `base64 -i release.jks -o release.jks.b64` works too; line breaks in the secret are harmless. Read the public
SHA-256 fingerprint:

```bash
keytool -list -v -keystore release.jks -alias telegram \
  | sed -n 's/^[[:space:]]*SHA256: //p'
```

The value is a colon-separated, uppercase SHA-256 fingerprint. It is public configuration, not a secret. The workflow
compares it with the keystore before building and with both signed artifacts afterwards.

### 3. Set the deployment's variables and secrets

Set these in the fork that deploys the site (Settings → Secrets and variables → Actions). They are per deployment.

| Kind     | Name                                                                                                                          | Value                                                                             |
| -------- | ----------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Variable | `ANDROID_PWA_ORIGIN`                                                                                                          | `https://tg.example.com` (no path or port; trailing `/` ok)                       |
| Variable | `ANDROID_PACKAGE_ID`                                                                                                          | `com.example.pigeongram`                                                          |
| Variable | `ANDROID_CERT_SHA256`                                                                                                         | The keystore's SHA-256 fingerprint                                                |
| Variable | `ANDROID_APP_NAME` / `ANDROID_LAUNCHER_NAME`                                                                                  | Optional; fall back to `VITE_APP_NAME` / `VITE_APP_SHORT_NAME`, then `Pigeongram` |
| Variable | `ANDROID_FIREBASE_APPLICATION_ID` / `ANDROID_FIREBASE_API_KEY` / `ANDROID_FIREBASE_PROJECT_ID` / `ANDROID_FIREBASE_SENDER_ID` | Optional native FCM client config; set all four together or none                  |
| Secret   | `ANDROID_KEYSTORE_BASE64`                                                                                                     | The base64 of `release.jks`                                                       |
| Secret   | `ANDROID_KEYSTORE_PASSWORD`                                                                                                   | The store password                                                                |
| Secret   | `ANDROID_KEY_ALIAS`                                                                                                           | `telegram`                                                                        |
| Secret   | `ANDROID_KEY_PASSWORD`                                                                                                        | The key password                                                                  |

`ANDROID_CERT_SHA256` is public: it is checked against the keystore and the built artifacts, and Continuous Deployment
passes `ANDROID_PACKAGE_ID` and `ANDROID_CERT_SHA256` to the Pages build as `VITE_ANDROID_PACKAGE_ID` and
`VITE_ANDROID_CERT_SHA256` so Pages emits `/.well-known/assetlinks.json`. Both variables must be set before Pages is
deployed for App Links verification to succeed. The keystore and its passwords are secrets; never commit them, share
them, or reuse another deployment's key. If you distribute through Play App Signing, the installed app is signed by
Google's app signing key; add that certificate to the live `assetlinks.json` too (the current build-time generator emits
the single configured certificate), otherwise Play-installed copies will fail App Links verification.

There is no Access-domain variable: the shell scopes its WebView to the hosting host, any `*.cloudflareaccess.com`
host, and (only while an Access login is in progress) the identity provider's hosts, so no IdP host needs to be
configured.

Native push is optional and has two halves. The Worker needs the three FCM service-account repository secrets
`FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` and `FCM_PROJECT_ID` (see [DEPLOYMENT.md](DEPLOYMENT.md)); the APK needs the four
`ANDROID_FIREBASE_*` repository variables above. Set neither or both sides to use native notifications; a deployment
with only browser Web Push can leave all of them unset.

### 4. Deploy Pages before building Android

The app loads the live origin, so the site has to be up when the build's preflight runs. Deploy the Pages project first,
then confirm it serves the SPA and its manifest:

```bash
curl -fsS https://tg.example.com/
curl -fsS https://tg.example.com/manifest.webmanifest
curl -fsS https://tg.example.com/.well-known/assetlinks.json
```

All three must return `200` directly. The Access application must stay path-scoped to `/user*`: the document, the
manifest, the icons, the service worker and the App Links statement stay public, while the account API and
`/user/login` are gated. The build's preflight fetches all three and refuses a statement that does not name this
package id and certificate.

### 5. Run the build

**Actions → Android Build → Run workflow.** The stable configuration comes from the variables above. The two optional
inputs are:

- `version_name` — defaults to the latest tag (with a leading `v` removed), or `0.0.0-dev.<run>` when the repository has
  no tags.
- `version_code` — defaults to the workflow run number.

The workflow:

1. validates the configuration (including optional all-or-nothing Firebase values) and the live origin, manifest and
   App Links statement for this package and certificate;
2. decodes the keystore into `$RUNNER_TEMP` with mode `0600`;
3. renders `android/build/` from `android/template/`, including the launcher icons drawn from the same paper-plane mark
   the SPA uses and the optional Firebase client resources;
4. builds the APK and AAB with the pinned Gradle `8.14.3` and Android Gradle plugin `8.13.0`;
5. verifies both signatures against the keystore fingerprint and that the APK declares the WebView launcher activity;
6. uploads `app-release-signed.apk`, `app-release-bundle.aab` and `SHA256SUMS`.

The step logic lives in `scripts/android/`, one script per step (`setup-sdk.ts`, `validate-config.ts`,
`decode-keystore.ts`, `verify-deployment.ts`, `render-android-project.ts`, `build-app.ts`, `verify-signatures.ts`,
`write-summary.ts`), so the workflow itself is only the sequence of commands. The rules the scripts enforce are covered
by `test/android/`.

Download the artifacts from the run and keep them somewhere durable; workflow artifacts expire. Verify the download:

```bash
sha256sum -c SHA256SUMS
```

### 6. Install and verify

```bash
adb install -r app-release-signed.apk
```

Open the app. The first paint is the deployment's splash, then the chat list or the intro — all inside the app, with no
address bar and no browser switch. Sign in through Cloudflare Access; the login completes in the WebView, identity
provider included. Then check a thread, an image, a video, the live updates socket, an attachment upload and a voice
note, and open an external (non-Telegram) link from a message: it opens in a Custom Tab over the app, and Back
returns to the unchanged thread.

Check the native seams too: a `https://<origin>/chat/<id>` link opens the app (App Links); long-press or right-click a
message and choose Share for the system share sheet, or share text from another app into Pigeongram and pick a chat
(it lands in that chat's draft); open Settings → Notifications and grant permission when Firebase is configured;
start a call, background the app and use the ongoing notification's End Call action; and press Back with a menu,
dialog or profile popup open to confirm Escape closes it first. Backgrounding the app closes the updates socket unless
a call is active, so the Worker can deliver push notifications.

Nothing about the app depends on the default browser: set it to any browser you like and the app still renders the PWA
itself.

## Versioning

Android's `versionCode` must increase for every update, and Google Play refuses an upload whose code is not higher than
the last one. The default is `github.run_number`, which increases for every run of this workflow and works for forks that
have no release tags. A workflow **re-run** keeps the same run number, so when re-uploading to Play set `version_code`
explicitly to a higher value.

`versionName` is the user-facing string. It does not have to be numeric, but the workflow accepts only letters, digits,
`.`, `_`, `+` and `-`, starting with a letter or digit. Keep it aligned with the web release for support.

The first build of a new package id has no previous code to beat; the default run number is fine, but pass
`version_code=1` if you prefer to start low. Play remembers the highest code ever uploaded.

## Google Play

- Upload the **AAB**, not the APK. The APK is for sideloading and device testing.
- Play App Signing re-signs the bundle with Google's app signing key. The workflow verifies the upload-key certificate;
  a Play-signed install is no longer byte-identical to the artifact, which is expected.
- Access is a login wall. Google's reviewers need a way through it; provide test credentials or an Access policy that
  admits the reviewer, or the review may be rejected for requiring an inaccessible login.
- Use your own app name and iconography. Do not imply that the app is an official Telegram product, and do not use
  “Telegram” in the product or launcher name: Telegram's Terms of Service forbid it. The defaults use `Pigeongram`.
- The shell supports Android 7.0 (API 24) and newer, targets SDK 36, and compiles with Java 17. When Play raises its
  target requirement, bump the plugin/Gradle pins in `android/template/build.gradle` and the workflow together and
  rebuild deliberately.
- Native Android notifications use FCM data messages, not browser Web Push. The app requests `POST_NOTIFICATIONS` when
  the reader enables notifications, registers its FCM token and P-256 public key with the Worker, and decrypts the
  Worker's encrypted payload in `PigeongramMessagingService`; no Google service-account key is embedded in the APK.
  Without the Worker's `FCM_*` secrets and the APK's `ANDROID_FIREBASE_*` config, the Settings screen reports
  notifications as not configured; browser Web Push in an installed PWA remains independent. Picture-in-picture for
  calls is not implemented.

## Troubleshooting

**An outside link opens in a browser tab instead of inside the app.** That is by design for links that leave the
hosting domain: the main WebView is scoped to the hosting host, `*.cloudflareaccess.com`, and the identity provider
only while an Access login is in progress. Every other http(s) link — same-tab, `target="_blank"` or `window.open()`
— opens in a Chrome Custom Tab over the app, and Back returns to the unchanged thread. The Custom Tab has the
browser's cookies, not the WebView's, so a link that needs the Access session (or any other sign-in) asks again there.

**The app opens the browser instead of the PWA.** That is the old Trusted Web Activity fallback (or an APK from another
deployment). This shell has no browser hand-off for the app itself; install the current run's APK and confirm the
package id with `adb shell dumpsys package <package-id> | grep versionCode`.

**The app shows a blank page.** The preflight only proves the origin was up at build time. Check the current deployment
and the Access path scope; the WebView loads the live origin on every launch and has no cached shell of its own beyond
the service worker.

**Voice notes do not record.** The SPA needs microphone access that a browser normally asks for. The shell requests
`RECORD_AUDIO` on the first recording; grant it in Android's permission dialog. If it was denied permanently, enable it
in Android Settings → Apps → Pigeongram → Permissions. The same permission serves calls.

**Notifications say they are not configured in the Android app.** The APK was built without the four
`ANDROID_FIREBASE_*` variables, or the Worker has no `FCM_*` secrets. Configure both, redeploy Pages/Worker with the
FCM secrets and rebuild/reinstall the APK. If notifications were allowed once and then denied, reset the permission in
Android Settings → Apps → Pigeongram → Notifications. A network blocking `fcm.googleapis.com` also prevents delivery,
but the Settings toggle itself still enrolls until the token request fails.

**Share does nothing or the share sheet is missing.** Message Share appears only in the Android shell, and only for a
single downloadable message or a message with text/a public link. A file larger than 100 MiB, a non-200 response from
`/user/file`, or a redirect is refused rather than shared; a missing content type falls back to
`application/octet-stream`. Incoming text shares require another app to send `text/plain` to Pigeongram.

**A chat link opens the browser instead of the app.** Confirm `ANDROID_PACKAGE_ID` and `ANDROID_CERT_SHA256` were set
when Pages was last deployed and `curl https://<origin>/.well-known/assetlinks.json` names this package and the
certificate that signed the installed APK. Play-installed builds are signed by Play's app signing key, so add that
fingerprint to the live statement as noted above. After fixing it, run `adb shell pm verify-app-links --re-verify
<package-id>` or reinstall the app.

**The call notification is missing in the background.** Calls need `RECORD_AUDIO` (granted when the call starts) and
notification permission on Android 13+; Android 14+ can refuse a microphone-type foreground service if microphone
permission was revoked. The call stays in the page, and the ongoing notification can be retried by making the call
active again.

**Attachments do not open the file picker.** The shell uses the system document picker with multiple selection enabled.
A device with no file manager cannot show one; install one and retry.

**Back leaves the app instead of closing the thread.** The shell targets SDK 36, where Android 16 no longer calls
`onBackPressed`, so it registers an `OnBackInvokedCallback` and asks the page first. The SPA exposes
`window.__pigeongramBack` (installed by the signed-in navigation in `apps/web/src/native-back.ts`), which first
dispatches a cancelable Escape keydown so an open dialog, menu, picker or profile popup can close itself; if it was
handled, the press stops there. Otherwise it is the same traversal as the in-app back button: it closes the media
viewer, leaves a chat, a comments thread or the archive for its parent, and answers "nothing to go back to" only on
the chat list, where the shell exits. Settings **is** a route (`/settings`, `/settings/<section>`), so back steps out of
a section to the settings index and then out of settings. When the page has no such function — the login screen, or a
web build older than the seam — the shell falls back to the WebView's back-forward list and then exits. An APK that
still exits from a chat is a build from before this seam; rebuild and reinstall it.

**`INSTALL_FAILED_UPDATE_INCOMPATIBLE`.** The same package id is installed but signed with a different key. Uninstall the
old app first, or choose a new package id (which makes it a new app).

**`INSTALL_FAILED_VERSION_DOWNGRADE`.** The new APK's version code is lower than the installed one. Raise `version_code`.

**The build fails fetching the origin or the manifest.** The deployment is not live, or Access is gating a public asset.
The preflight names the URL and status.

**Gradle cannot find the SDK or the keystore.** The render step writes `local.properties` and `keystore.properties` from
the workflow's environment. Confirm `ANDROID_SDK_ROOT` and the decoded keystore path exist; locally, run the steps in
`scripts/android/` in the same order as the workflow.

**The AAB will not install with `adb install`.** That is expected; AABs are for Play. Use the APK for device testing, or
`bundletool` to generate APKs from the bundle.

**The signing key is lost.** You cannot update the installed app with a new key. Play App Signing may allow an upload-key
reset; otherwise you need a new package id and a fresh install.

## Trust model

- Build your own app and sign it with your own key. Do not install an APK built and signed by another deployment.
- Never share the keystore or its passwords. The signing key is the app's update authority.
- The workflow's artifacts are for the deployment that ran it. There is deliberately no upstream release asset to
  mistake for a generic app.
- Inspect the workflow and the template before trusting them; both are small and reviewed in the repository. The WebView
  renders the live origin over HTTPS and the worker is the only API surface. The app exposes no `addJavascriptInterface`
  object; its only page/native channel is the origin-targeted `WebMessagePort` described above, whose JSON frames are
  validated on both ends. The shell never sends account tokens through a URL.
- The WebView disables file access and `content://` URL access; page JavaScript cannot reach a content provider. It starts
  on the deployed HTTPS origin and refuses cleartext traffic. Attachments go through the system document picker instead,
  which grants the app a read permission for each chosen URI.
- Outbound sharing downloads only the deployment's own HTTPS `/user/file` route using the WebView's Access session,
  rejects redirects and oversized/typed-invalid bodies, and pins the cache copy to a `FileProvider` directory. Native
  push encryption uses a P-256 key generated and kept in app storage; the Worker sees only its public point and never
  gets a Google service-account key in the APK.
- The foreground call service exists only while a call is active; its notification End Call action is a broadcast that
  returns to the page's call controller, and Android 14+ permission refusals stop the service rather than crashing.
- JavaScript is deliberately enabled: the deployed origin is a React SPA, so a WebView with JS disabled would render
  nothing. CodeQL's `java/android/websettings-javascript-enabled` alert is suppressed at the call with that justification.
  The controls in this section bound it: the shell starts on the compiled-in HTTPS origin, cleartext traffic is refused,
  file and `content://` access are off, no `addJavascriptInterface` bridge is exposed, and the account API is Access-gated
  with no token in the URL. Main-frame navigations are scoped in `MainActivity`: only the hosting host, any
  `*.cloudflareaccess.com` host, and — transiently, from `/user/login` until the round trip lands back on the hosting
  host — the Access identity provider's hosts may load in the WebView, so the login completes here with its cookies.
  Every other http(s) link, including `target="_blank"` and `window.open()` requests (routed through `onCreateWindow`'s
  throwaway child window), opens in a Chrome Custom Tab over the app (the AndroidX Browser library), a server redirect
  that bypasses `shouldOverrideUrlLoading` is caught in `onPageStarted` and handed out the same way, and non-http(s)
  schemes go to the system handler for the scheme. Subframe loads are not scoped. Never add a privileged bridge or put
  an account token in a URL.
