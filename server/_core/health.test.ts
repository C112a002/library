import { afterEach, describe, expect, it, vi } from "vitest";
import { getHealthPayload } from "./health";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("health payload", () => {
  it("reports a short revision for a valid Railway commit SHA", () => {
    vi.stubEnv("RAILWAY_GIT_COMMIT_SHA", "d0beb8f5c55b36df7d674d55965a23b8d54ad69b");

    expect(getHealthPayload()).toEqual({
      status: "ok",
      revision: "d0beb8f5c55b",
    });
  });

  it("returns a healthy response without exposing an invalid revision", () => {
    vi.stubEnv("RAILWAY_GIT_COMMIT_SHA", "not-a-sha");

    expect(getHealthPayload()).toEqual({
      status: "ok",
      revision: null,
    });
  });

  it("uses a null revision when Railway has no Git-triggered commit", () => {
    vi.stubEnv("RAILWAY_GIT_COMMIT_SHA", "");

    expect(getHealthPayload()).toEqual({
      status: "ok",
      revision: null,
    });
  });
});
