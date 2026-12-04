export type ApiDocument = {
  info: { title: string; version: string; description?: string };
  paths: Record<string, Record<string, { summary?: string; description?: string; responses?: Record<string, unknown> }>>;
};

function escape(value: string): string {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]!);
}

/** Documentation is rendered from the same OpenAPI document used for code generation. */
export function renderApiDocumentation(document: ApiDocument): string {
  const operations = Object.entries(document.paths).flatMap(([path, methods]) =>
    Object.entries(methods).filter(([method]) => ["get", "post", "put", "patch", "delete", "head", "options"].includes(method))
      .map(([method, operation]) => `<article><h2><code>${escape(method.toUpperCase())} /api${escape(path)}</code></h2>
<p>${escape(operation.summary ?? "")}</p><p>${escape(operation.description ?? "")}</p>
<p>Response codes: ${escape(Object.keys(operation.responses ?? {}).join(", "))}</p>
<pre>curl --include &lt;your-app-origin&gt;/api${escape(path)}</pre></article>`),
  ).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Airdrop Launchpad — API documentation</title><link rel="stylesheet" href="/api/docs.css"></head>
<body><main><a href="/">Back to foundation</a><h1>Foundation API</h1><p>Contract version ${escape(document.info.version)}</p>
<p>${escape(document.info.description ?? "")}</p><p><a href="/api/openapi.json">Complete OpenAPI 3.1 contract (JSON)</a></p>
<p>Only read-only foundation endpoints are available. No authentication, administrative or financial operations are exposed.</p>
<p>Liveness returns HTTP 200 while the process accepts requests. Readiness returns 503 when the database, schema or environment binding fails.
The foundation summary returns 200 with an explicit not_ready result so its failure details remain visible.</p>
${operations}<h2>Error format</h2><pre>{"error":{"code":"NOT_FOUND","message":"Resource not found.","requestId":"server-generated-uuid"}}</pre>
<p>All responses include X-Request-Id. API responses are not cached. Unknown routes return JSON errors, not HTML or stack traces.</p>
</main></body></html>`;
}

export const documentationCss = "body{font:16px/1.6 system-ui,sans-serif;color:#173351;background:#f4f7fc;margin:0}main{max-width:960px;padding:32px 20px;margin:auto}article{padding:18px;background:white;border:1px solid #d5e2f4;border-radius:8px;margin:18px 0}a{color:#1658bd}code,pre{font-family:ui-monospace,monospace;overflow-wrap:anywhere;white-space:pre-wrap}h2{font-size:18px}a:focus-visible{outline:3px solid #1658bd;outline-offset:4px}";
