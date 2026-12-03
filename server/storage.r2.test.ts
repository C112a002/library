import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { storageGetSignedUrl, storagePutPrivate } from "./storage";

describe("Cloudflare R2 private storage", () => {
  beforeEach(() => {
    vi.stubEnv("R2_ACCOUNT_ID", "0123456789abcdef0123456789abcdef");
    vi.stubEnv("R2_ACCESS_KEY_ID", "test-access-key");
    vi.stubEnv("R2_SECRET_ACCESS_KEY", "test-secret-key-only-for-unit-tests");
    vi.stubEnv("R2_BUCKET_NAME", "library-private");
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  it("uploads PDF bytes to a private-prefixed R2 object", async () => {
    const send = vi.spyOn(S3Client.prototype, "send").mockResolvedValue({} as never);
    const result = await storagePutPrivate("books/example.pdf", Buffer.from("%PDF-1.7"), "application/pdf");

    expect(result.key).toMatch(/^private\/books\/example_[0-9a-f]{8}\.pdf$/);
    expect(send).toHaveBeenCalledOnce();
    const command = send.mock.calls[0][0];
    expect(command).toBeInstanceOf(PutObjectCommand);
    expect(command.input).toMatchObject({
      Bucket: "library-private",
      Key: result.key,
      ContentType: "application/pdf",
      CacheControl: "private, no-store",
    });
  });

  it("creates short-lived signed GET URLs only for private keys", async () => {
    const signed = new URL(await storageGetSignedUrl("private/books/record.pdf", 300));
    expect(signed.hostname).toBe("library-private.0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com");
    expect(signed.pathname).toBe("/private/books/record.pdf");
    expect(signed.searchParams.get("X-Amz-Expires")).toBe("300");

    const minimum = new URL(await storageGetSignedUrl("private/books/record.pdf", 30));
    expect(minimum.searchParams.get("X-Amz-Expires")).toBe("60");
    const maximum = new URL(await storageGetSignedUrl("private/books/record.pdf", 86400));
    expect(maximum.searchParams.get("X-Amz-Expires")).toBe("3600");
    await expect(storageGetSignedUrl("public/books/record.pdf", 300)).rejects.toThrow("private/");
  });

  it("fails closed when any required R2 setting is missing", async () => {
    vi.stubEnv("R2_BUCKET_NAME", "");
    await expect(storageGetSignedUrl("private/books/record.pdf", 300)).rejects.toThrow("R2_BUCKET_NAME");
  });
});
