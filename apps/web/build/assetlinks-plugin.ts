import type { Plugin } from 'vite';

/**
Android App Links verification for the WebView shell.

The Android workflow uses the same repository variables (`ANDROID_PACKAGE_ID`
and `ANDROID_CERT_SHA256`), and its preflight checks this live file matches
the signing certificate before building. A deployment that does not configure
an Android package emits no file.
*/
export interface AndroidLinkConfig {
  readonly packageId: string;
  /**
  Uppercase, colon-separated SHA-256 certificate fingerprint.
  */
  readonly certSha256: string;
}

const PACKAGE_ID = /^[A-Z]\w*(?:\.[A-Z]\w*)+$/i;

export function normalizeCertSha256(value: string): string {
  const compact = value.replaceAll(/[: ]/g, '').toUpperCase();
  if (!/^[0-9A-F]{64}$/.test(compact)) {
    throw new Error('VITE_ANDROID_CERT_SHA256 must be a SHA-256 certificate fingerprint');
  }
  return (compact.match(/../g) ?? []).join(':');
}

export function readAndroidLinkConfig(env: Record<string, string | undefined>): AndroidLinkConfig | null {
  const packageId = env.VITE_ANDROID_PACKAGE_ID?.trim() ?? '';
  const fingerprint = env.VITE_ANDROID_CERT_SHA256?.trim() ?? '';
  if (packageId.length === 0 && fingerprint.length === 0) return null;
  if (packageId.length === 0) throw new Error('VITE_ANDROID_PACKAGE_ID is required with VITE_ANDROID_CERT_SHA256');
  if (fingerprint.length === 0) throw new Error('VITE_ANDROID_CERT_SHA256 is required with VITE_ANDROID_PACKAGE_ID');
  if (!PACKAGE_ID.test(packageId)) {
    throw new Error('VITE_ANDROID_PACKAGE_ID must be a reverse-DNS application id');
  }
  return { packageId, certSha256: normalizeCertSha256(fingerprint) };
}

export function createAssetLinks(config: AndroidLinkConfig): string {
  return `${JSON.stringify(
    [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: config.packageId,
          sha256_cert_fingerprints: [config.certSha256],
        },
      },
    ],
    null,
    2,
  )}\n`;
}

export const ASSET_LINKS_PATH = '/.well-known/assetlinks.json';

export function assetLinksPlugin(config: AndroidLinkConfig | null): Plugin {
  return {
    name: 'android-asset-links',
    generateBundle() {
      if (config === null) return;
      this.emitFile({ type: 'asset', fileName: '.well-known/assetlinks.json', source: createAssetLinks(config) });
    },
    configureServer(server) {
      if (config === null) return;
      server.middlewares.use((request, response, next) => {
        if ((request.url ?? '').split('?', 1)[0] !== ASSET_LINKS_PATH) {
          next();
          return;
        }
        response.setHeader('content-type', 'application/json');
        response.end(createAssetLinks(config));
      });
    },
  };
}
