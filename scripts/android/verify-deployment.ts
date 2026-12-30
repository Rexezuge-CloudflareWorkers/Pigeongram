/**
 * Checks the live origin the app will load.
 *
 * The WebView renders the deployed origin directly, so the origin has to be up
 * and serve the SPA's manifest. App Links additionally require the live
 * `/.well-known/assetlinks.json` to name this deployment's package id and
 * signing certificate before the native build spends minutes on Gradle. That
 * check belongs here, before the slow build, so a stale Pages deployment fails
 * in seconds.
 */

import { isEntrypoint } from '../lib/entrypoint.ts';
import { requiredEnv, runStep } from './actions.ts';
import { normalizeFingerprint } from './fingerprint.ts';

const FETCH_TIMEOUT_MS = 30_000;

export interface DeploymentExpectations {
  /** `https://host`, no trailing path. */
  readonly origin: string;
  readonly packageId: string;
  readonly certSha256: string;
  readonly fetchImpl?: typeof fetch;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Fetches one URL and requires a direct `200`. */
export async function fetchOk(url: string, fetchImpl: typeof fetch = fetch): Promise<Uint8Array> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      redirect: 'manual',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${url} could not be fetched (${reason})`);
  }
  if (response.status !== 200) {
    throw new Error(`${url} returned HTTP ${response.status}`);
  }
  return new Uint8Array(await response.arrayBuffer());
}

/** Reads the PWA manifest's name, proof that the origin serves this SPA. */
export function readManifestName(bytes: Uint8Array): string {
  let manifest: unknown;
  try {
    manifest = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('The live web manifest is not valid JSON');
  }
  const name = isRecord(manifest) ? manifest.name : undefined;
  if (typeof name !== 'string' || name.length === 0) {
    throw new Error('The live web manifest has no name');
  }
  return name;
}

/**
 * Checks that the live Digital Asset Links statement verifies this Android
 * package and signing certificate.
 */
export function readAssetLinks(bytes: Uint8Array, packageId: string, certSha256: string): void {
  let statement: unknown;
  try {
    statement = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('The live assetlinks.json is not valid JSON');
  }
  if (!Array.isArray(statement)) {
    throw new Error('The live assetlinks.json must be a JSON array');
  }
  const expected = normalizeFingerprint(certSha256);
  const verified = statement.some((entry) => {
    if (!isRecord(entry) || !isRecord(entry.target)) return false;
    const relations = entry.relation;
    const target = entry.target;
    const fingerprints = target.sha256_cert_fingerprints;
    return (
      Array.isArray(relations) &&
      relations.includes('delegate_permission/common.handle_all_urls') &&
      target.namespace === 'android_app' &&
      target.package_name === packageId &&
      Array.isArray(fingerprints) &&
      fingerprints.some((value) => typeof value === 'string' && matchesFingerprint(value, expected))
    );
  });
  if (!verified) {
    throw new Error(`The live assetlinks.json does not verify ${packageId} with ${expected}`);
  }
}

function matchesFingerprint(value: string, expected: string): boolean {
  try {
    return normalizeFingerprint(value) === expected;
  } catch {
    return false;
  }
}

/** Fetches the document, manifest and App Links statement the app relies on. */
export async function verifyDeployment(expectations: DeploymentExpectations): Promise<void> {
  const { origin, packageId, certSha256, fetchImpl = fetch } = expectations;
  const [, manifest, assetLinks] = await Promise.all([
    fetchOk(`${origin}/`, fetchImpl),
    fetchOk(`${origin}/manifest.webmanifest`, fetchImpl),
    fetchOk(`${origin}/.well-known/assetlinks.json`, fetchImpl),
  ]);

  console.log(`The live web manifest names "${readManifestName(manifest)}".`);
  readAssetLinks(assetLinks, packageId, certSha256);
  console.log(`The live App Links statement verifies ${packageId}.`);
}

if (isEntrypoint(import.meta.url)) {
  runStep('Android preflight', async () => {
    const origin = requiredEnv('ANDROID_ORIGIN');
    const packageId = requiredEnv('ANDROID_PACKAGE_ID');
    const certSha256 = requiredEnv('ANDROID_CERT_SHA256');
    await verifyDeployment({ origin, packageId, certSha256 });
    console.log('The live deployment is ready for the app build.');
  });
}
