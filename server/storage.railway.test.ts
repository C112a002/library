import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storageGetSignedUrl, storagePutPrivate } from "./storage";

describe("Railway Storage Bucket private storage", () => {
  beforeEach(() => {
    vi.stubEnv("STORAGE_ENDPOINT", "https://t3.storageapi.dev");
    vi.stubEnv("STORAGE_REGION", "auto");
    vi.stubEnv("STORAGE_ACCESS_KEY_ID", "test-access-key");
    vi.stubEnv("STORAGE_SECRET_ACCESS_KEY", "test-secret-key-only-for-unit-tests");
    vi.stubEnv("STORAGE_BUCKET_NAME", "library-private-hash");
    vi.stubEnv("STORAGE_FORCE_PATH_STYLE", "false");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("uploads PDF bytes to a private-prefixed bucket object", async () => {
    const send = vi.spyOn(S3Client.prototype, "send").mockResolvedValue({} as never);
    const result = await storagePutPrivate("books/example.pdf", Buffer.from("%PDF-1.7"), "application/pdf");

    expect(result.key).toMatch(/^private\/books\/example_[0-9a-f]{8}\.pdf$/);
    expect(send).toHaveBeenCalledOnce();
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: "library-private-hash",
      Key: result.key,
      ContentType: "application/pdf",
      CacheControl: "private, no-store",
    });
  });

  it("creates short-lived virtual-hosted signed GET URLs only for private keys", async () => {
    const signed = new URL(await storageGetSignedUrl("private/books/record.pdf", 300));
    expect(signed.hostname).toBe("library-private-hash.t3.storageapi.dev");
    expect(signed.pathname).toBe("/private/books/record.pdf");
    expect(signed.searchParams.get("X-Amz-Expires")).toBe("300");

    const minimum = new URL(await storageGetSignedUrl("private/books/record.pdf", 30));
    expect(minimum.searchParams.get("X-Amz-Expires")).toBe("60");
    const maximum = new URL(await storageGetSignedUrl("private/books/record.pdf", 86400));
    expect(maximum.searchParams.get("X-Amz-Expires")).toBe("3600");
    await expect(storageGetSignedUrl("public/books/record.pdf", 300)).rejects.toThrow("private/");
  });

  it("supports path-style endpoints when the Bucket credentials require them", async () => {
    vi.stubEnv("STORAGE_FORCE_PATH_STYLE", "true");
    const signed = new URL(await storageGetSignedUrl("private/books/record.pdf", 300));
    expect(signed.hostname).toBe("t3.storageapi.dev");
    expect(signed.pathname).toBe("/library-private-hash/private/books/record.pdf");
  });

  it("fails closed when any required storage setting is missing", async () => {
    vi.stubEnv("STORAGE_BUCKET_NAME", "");
    await expect(storageGetSignedUrl("private/books/record.pdf", 300)).rejects.toThrow("STORAGE_BUCKET_NAME");
  });

  it("rejects non-HTTPS bucket endpoints", async () => {
    vi.stubEnv("STORAGE_ENDPOINT", "http://t3.storageapi.dev");
    await expect(storageGetSignedUrl("private/books/record.pdf", 300)).rejects.toThrow("HTTPS");
  });
});
