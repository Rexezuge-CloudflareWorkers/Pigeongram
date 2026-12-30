import { describe, expect, it } from 'vitest';
import { createAssetLinks, normalizeCertSha256, readAndroidLinkConfig } from '../../apps/web/build/assetlinks-plugin';

const FINGERPRINT = '16:9F:F8:BE:66:C3:DF:9E:7F:48:B0:4B:5C:10:E0:51:98:BE:ED:1B:71:28:50:49:E9:98:06:B2:FC:AD:FC:BA';
const BARE = FINGERPRINT.replaceAll(':', '');

describe('Android App Links assetlinks', () => {
  it('normalizes the certificate fingerprint to colon-separated uppercase', () => {
    expect(normalizeCertSha256(BARE.toLowerCase())).toBe(FINGERPRINT);
    expect(normalizeCertSha256(FINGERPRINT)).toBe(FINGERPRINT);
    expect(() => normalizeCertSha256('AA:BB')).toThrow('VITE_ANDROID_CERT_SHA256');
  });

  it('emits nothing when no Android package is configured', () => {
    expect(readAndroidLinkConfig({})).toBeNull();
  });

  it('rejects a half-configured pair', () => {
    expect(() => readAndroidLinkConfig({ VITE_ANDROID_PACKAGE_ID: 'com.example.app' })).toThrow('VITE_ANDROID_CERT_SHA256 is required');
    expect(() => readAndroidLinkConfig({ VITE_ANDROID_CERT_SHA256: BARE })).toThrow('VITE_ANDROID_PACKAGE_ID is required');
  });

  it('reads the pair and writes the verification statement', () => {
    const config = readAndroidLinkConfig({
      VITE_ANDROID_PACKAGE_ID: 'com.example.telegramweb',
      VITE_ANDROID_CERT_SHA256: BARE,
    });
    expect(config).toEqual({ packageId: 'com.example.telegramweb', certSha256: FINGERPRINT });
    expect(JSON.parse(createAssetLinks(config!))).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'com.example.telegramweb',
          sha256_cert_fingerprints: [FINGERPRINT],
        },
      },
    ]);
  });
});
