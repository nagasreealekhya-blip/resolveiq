// Local Alertmanager webhook receiver (observability-profile compose service).
// Validates the Alertmanager webhook payload shape, logs one structured line
// per delivery (redacting common secret-looking values is not needed: alert
// labels/annotations are trusted config) and returns 200 so Alertmanager marks
// the notification delivered. Also exposes GET /healthz.
// Usage: node scripts/alert-webhook-sink.mjs [--port 9095] [--host 0.0.0.0]
import http from "node:http";
import { pathToFileURL } from "node:url";

/** Validate an Alertmanager webhook payload (version 4). */
export function validateAlertPayload(payload) {
  if (!payload || typeof payload !== "object") return { ok: false, error: "payload must be an object" };
  if (payload.version !== "4") return { ok: false, error: "version must be 4" };
  if (!Array.isArray(payload.alerts)) return { ok: false, error: "alerts must be an array" };
  for (const [i, alert] of payload.alerts.entries()) {
    if (!alert || typeof alert !== "object") return { ok: false, error: `alerts[${i}] must be an object` };
    if (typeof alert.status !== "string") return { ok: false, error: `alerts[${i}].status must be a string` };
    if (!alert.labels || typeof alert.labels !== "object") return { ok: false, error: `alerts[${i}].labels must be an object` };
  }
  return { ok: true };
}

export function createSinkServer({ log = console.log } = {}) {
  return http.createServer((req, res) => {
    if (req.method === "GET" && req.url === "/healthz") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ status: "ok" }));
      return;
    }
    if (req.method !== "POST" || !req.url?.startsWith("/alerts")) {
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
      return;
    }
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1_000_000) req.destroy();
    });
    req.on("end", () => {
      let payload;
      try {
        payload = JSON.parse(body || "{}");
      } catch {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "invalid JSON" }));
        return;
      }
      const check = validateAlertPayload(payload);
      if (!check.ok) {
        res.writeHead(422, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: check.error }));
        return;
      }
      const names = payload.alerts.map(a => a.labels.alertname || "unnamed");
      log(JSON.stringify({
        msg: "alertmanager_webhook_received",
        receiver: payload.receiver || null,
        status: payload.status || null,
        alerts: payload.alerts.length,
        alertnames: names,
        receivedAt: new Date().toISOString(),
      }));
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ received: payload.alerts.length }));
    });
  });
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const args = process.argv.slice(2);
  let port = Number(process.env.ALERT_WEBHOOK_PORT || 9095);
  let host = process.env.ALERT_WEBHOOK_HOST || "0.0.0.0";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port") port = Number(args[++i]);
    else if (args[i] === "--host") host = args[++i];
  }
  const server = createSinkServer();
  server.listen(port, host, () => console.log(`alert webhook sink listening on http://${host}:${port}`));
  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
