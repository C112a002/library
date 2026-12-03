// Preconfigured storage helpers for Manus WebDev templates (V2 dual-space: public/ vs private/)
// Uploads via Forge Server presigned URL to S3 (PUT direct).
// - Public assets: use storagePutPublic() -> stored under public/..., rendered via /manus-storage/public/...
// - Private assets: use storagePutPrivate() -> stored under private/... (never exposed via /manus-storage/*);
//   persist only the object key in DB and issue short-lived signed URLs via storageGetSignedUrl(key, 300)
//   after authenticating & authorizing the end-user in your backend.

import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { ENV } from "./_core/env";

function getForgeConfig() {
  const forgeUrl = ENV.forgeApiUrl;
  const forgeKey = ENV.forgeApiKey;

  if (!forgeUrl || !forgeKey) {
    throw new Error(
      "Storage config missing: set MANUS_API_URL and MANUS_API_KEY",
    );
  }

  return { forgeUrl: forgeUrl.replace(/\/+$/, ""), forgeKey };
}

type S3StorageConfig = {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  forcePathStyle: boolean;
};

let storageCache: { config: S3StorageConfig; client: S3Client } | null = null;

function getStorageResources() {
  const config: S3StorageConfig = {
    endpoint: process.env.STORAGE_ENDPOINT?.trim().replace(/\/+$/, "") ?? "",
    region: process.env.STORAGE_REGION?.trim() ?? "",
    accessKeyId: process.env.STORAGE_ACCESS_KEY_ID?.trim() ?? "",
    secretAccessKey: process.env.STORAGE_SECRET_ACCESS_KEY?.trim() ?? "",
    bucketName: process.env.STORAGE_BUCKET_NAME?.trim() ?? "",
    forcePathStyle: process.env.STORAGE_FORCE_PATH_STYLE?.trim().toLowerCase() === "true",
  };
  if (!config.endpoint || !config.region || !config.accessKeyId || !config.secretAccessKey || !config.bucketName) {
    throw new Error(
      "Storage config missing: set STORAGE_ENDPOINT, STORAGE_REGION, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY, and STORAGE_BUCKET_NAME",
    );
  }

  let endpointUrl: URL;
  try {
    endpointUrl = new URL(config.endpoint);
  } catch {
    throw new Error("STORAGE_ENDPOINT must be a valid HTTPS URL");
  }
  if (endpointUrl.protocol !== "https:" || endpointUrl.username || endpointUrl.password) {
    throw new Error("STORAGE_ENDPOINT must be an HTTPS URL without embedded credentials");
  }

  if (
    !storageCache ||
    storageCache.config.endpoint !== config.endpoint ||
    storageCache.config.region !== config.region ||
    storageCache.config.accessKeyId !== config.accessKeyId ||
    storageCache.config.secretAccessKey !== config.secretAccessKey ||
    storageCache.config.bucketName !== config.bucketName ||
    storageCache.config.forcePathStyle !== config.forcePathStyle
  ) {
    storageCache = {
      config,
      client: new S3Client({
        region: config.region,
        endpoint: config.endpoint,
        forcePathStyle: config.forcePathStyle,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      }),
    };
  }
  return { client: storageCache.client, bucketName: config.bucketName };
}

function normalizeKey(relKey: string): string {
  return relKey.replace(/^\/+/, "");
}

function ensureSpacePrefix(relKey: string, prefix: "public/" | "private/"): string {
  const normalized = normalizeKey(relKey);
  if (normalized.startsWith(prefix)) return normalized;
  if (normalized.startsWith("public/") || normalized.startsWith("private/")) {
    throw new Error(`Storage key "${normalized}" conflicts with target space "${prefix}"`);
  }
  return `${prefix}${normalized}`;
}

function appendHashSuffix(relKey: string): string {
  const hash = crypto.randomUUID().replace(/-/g, "").slice(0, 8);
  const lastDot = relKey.lastIndexOf(".");
  if (lastDot === -1) return `${relKey}_${hash}`;
  return `${relKey.slice(0, lastDot)}_${hash}${relKey.slice(lastDot)}`;
}

/**
 * @deprecated Prefer `storagePutPublic()` for publicly deliverable assets or
 * `storagePutPrivate()` for access-controlled files. Bare keys without a
 * `public/` prefix return `404` on `/manus-storage/*` under `strict_public_only`
 * and remain publicly reachable under `legacy_all`.
 */
export async function storagePut(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
): Promise<{ key: string; url: string }> {
  const { forgeUrl, forgeKey } = getForgeConfig();
  const key = appendHashSuffix(normalizeKey(relKey));

  // 1. Get presigned PUT URL from Forge
  const presignUrl = new URL("v1/storage/presign/put", forgeUrl + "/");
  presignUrl.searchParams.set("path", key);

  const presignResp = await fetch(presignUrl, {
    headers: { Authorization: `Bearer ${forgeKey}` },
  });

  if (!presignResp.ok) {
    const msg = await presignResp.text().catch(() => presignResp.statusText);
    throw new Error(`Storage presign failed (${presignResp.status}): ${msg}`);
  }

  const { url: s3Url } = (await presignResp.json()) as { url: string };
  if (!s3Url) throw new Error("Forge returned empty presign URL");

  // 2. PUT file directly to S3
  const blob =
    typeof data === "string"
      ? new Blob([data], { type: contentType })
      : new Blob([data as any], { type: contentType });

  const uploadResp = await fetch(s3Url, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: blob,
  });

  if (!uploadResp.ok) {
    throw new Error(`Storage upload to S3 failed (${uploadResp.status})`);
  }

  return { key, url: `/manus-storage/${key}` };
}

/**
 * Upload a publicly deliverable asset under `public/`.
 * Returns `{ key, url }` where `url` is `/manus-storage/public/...`.
 */
export async function storagePutPublic(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
): Promise<{ key: string; url: string }> {
  return storagePut(ensureSpacePrefix(relKey, "public/"), data, contentType);
}

/**
 * Upload an access-controlled private file under `private/` to the configured Railway S3 bucket.
 * Store only the object key in the database; never expose the bucket publicly.
 */
export async function storagePutPrivate(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
): Promise<{ key: string }> {
  const { client, bucketName } = getStorageResources();
  const key = appendHashSuffix(ensureSpacePrefix(relKey, "private/"));
  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: key,
      Body: typeof data === "string" ? Buffer.from(data) : data,
      ContentType: contentType,
      CacheControl: "private, no-store",
    }),
  );
  return { key };
}

/**
 * @deprecated Prefer rendering `/manus-storage/public/...` returned by
 * `storagePutPublic()` for public assets, or issuing a short-lived URL via
 * `storageGetSignedUrl(key, 300)` after backend authorization for `private/` files.
 */
export async function storageGet(relKey: string): Promise<{ key: string; url: string }> {
  const key = normalizeKey(relKey);
  return { key, url: `/manus-storage/${key}` };
}

/**
 * Issue a short-lived signed GET URL after the caller has authorized the reader.
 * `expiresSeconds` is clamped to `[60, 3600]` seconds when provided.
 */
export async function storageGetSignedUrl(
  relKey: string,
  expiresSeconds?: number,
): Promise<string> {
  const { client, bucketName } = getStorageResources();
  const key = normalizeKey(relKey);
  if (!key.startsWith("private/")) throw new Error("Signed downloads are restricted to private/ objects");
  const requested = Number.isFinite(expiresSeconds) && (expiresSeconds ?? 0) > 0
    ? Math.floor(expiresSeconds!)
    : 300;
  const expiresIn = Math.min(3600, Math.max(60, requested));
  return getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: bucketName, Key: key, ResponseCacheControl: "private, no-store" }),
    { expiresIn },
  );
}
