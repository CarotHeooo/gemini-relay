// Free Gemini API Location Relay for Vercel ($0, pinned to Singapore sin1 in vercel.json)
// Only forwards allowlisted Gemini API paths to generativelanguage.googleapis.com.
// Zero logging of API keys or prompt contents.

const UPSTREAM_ORIGIN = "https://generativelanguage.googleapis.com";
const ALLOWED_PATH_RE = /^\/(?:v1beta|v1)\/(?:models\/[A-Za-z0-9._:@\-]+|openai\/chat\/completions|openai\/models)(?:\?.*)?$/;

export default async function handler(req, res) {
  const rawUrl = String(req.url || "");
  if (req.method === "GET" && (rawUrl === "/api/health" || rawUrl === "/health")) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ ok: true, service: "gemini-relay-vercel", upstream: UPSTREAM_ORIGIN });
  }
  if (req.method === "OPTIONS") {
    return res.status(204).end();
  }
  if (req.method !== "POST" && req.method !== "GET") {
    return res.status(405).json({ error: { message: "Method not allowed" } });
  }

  // Normalize path when routed via Vercel catch-all /api/[[...path]]
  const normalizedPath = rawUrl.startsWith("/api/") ? rawUrl.slice(4) : rawUrl;
  if (normalizedPath.includes("..") || normalizedPath.includes("//") || !ALLOWED_PATH_RE.test(normalizedPath)) {
    return res.status(403).json({ error: { message: "Path not allowed by gemini-relay" } });
  }

  const relaySecret = String(process.env.RELAY_SECRET || "").trim();
  if (relaySecret) {
    const got = String(req.headers["x-relay-secret"] || "").trim();
    if (got !== relaySecret) {
      return res.status(401).json({ error: { message: "Unauthorized relay request" } });
    }
  }

  const headers = {
    "Content-Type": req.headers["content-type"] || "application/json",
    Accept: "application/json",
  };
  if (req.headers["x-goog-api-key"]) headers["x-goog-api-key"] = String(req.headers["x-goog-api-key"]);
  if (req.headers.authorization) headers.Authorization = String(req.headers.authorization);

  const body = req.method === "POST"
    ? (typeof req.body === "string" ? req.body : JSON.stringify(req.body || {}))
    : undefined;

  const upstreamResp = await fetch(`${UPSTREAM_ORIGIN}${normalizedPath}`, {
    method: req.method,
    headers,
    body,
    redirect: "manual",
  });

  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  const ctype = upstreamResp.headers.get("content-type");
  if (ctype) res.setHeader("Content-Type", ctype);
  const retryAfter = upstreamResp.headers.get("retry-after");
  if (retryAfter) res.setHeader("Retry-After", retryAfter);

  const text = await upstreamResp.text();
  return res.status(upstreamResp.status).send(text);
}
