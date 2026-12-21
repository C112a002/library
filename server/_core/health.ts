export function getHealthPayload(commitSha = process.env.RAILWAY_GIT_COMMIT_SHA) {
  const normalizedSha = typeof commitSha === "string" ? commitSha.trim() : "";
  const revision = /^[0-9a-f]{7,40}$/i.test(normalizedSha) ? normalizedSha.slice(0, 12) : null;

  return {
    status: "ok" as const,
    revision,
  };
}
