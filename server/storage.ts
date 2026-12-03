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

type R2Config = {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
};

let r2Cache: { config: R2Config; client: S3Client } | null = null;

function getR2Resources() {
  const config: R2Config = {
    accountId: process.env.R2_ACCOUNT_ID?.trim() ?? "",
    accessKeyId: process.env.R2_ACCESS_KEY_ID?.trim() ?? "",
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY?.trim() ?? "",
    bucketName: process.env.R2_BUCKET_NAME?.trim() ?? "",
  };
  if (!config.accountId || !config.accessKeyId || !config.secretAccessKey || !config.bucketName) {
    throw new Error(
      "R2 storage config missing: set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, and R2_BUCKET_NAME",
    );
  }

  if (
    !r2Cache ||
    r2Cache.config.accountId !== config.accountId ||
    r2Cache.config.accessKeyId !== config.accessKeyId ||
    r2Cache.config.secretAccessKey !== config.secretAccessKey ||
    r2Cache.config.bucketName !== config.bucketName
  ) {
    r2Cache = {
      config,
      client: new S3Client({
        region: "auto",
        endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
        credentials: {
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
        },
      }),
    };
  }
  return { client: r2Cache.client, bucketName: config.bucketName };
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
 * Upload an access-controlled private file under `private/` to the R2 bucket.
 * Store only the object key in the database; never expose the bucket publicly.
 */
export async function storagePutPrivate(
  relKey: string,
  data: Buffer | Uint8Array | string,
  contentType = "application/octet-stream",
): Promise<{ key: string }> {
  const { client, bucketName } = getR2Resources();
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
 * Issue a short-lived R2 signed GET URL after the caller has authorized the reader.
 * `expiresSeconds` is clamped to `[60, 3600]` seconds when provided.
 */
export async function storageGetSignedUrl(
  relKey: string,
  expiresSeconds?: number,
): Promise<string> {
  const { client, bucketName } = getR2Resources();
  const key = normalizeKey(relKey);
  if (!key.startsWith("private/")) throw new Error("R2 signed downloads are restricted to private/ objects");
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
