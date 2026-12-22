import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { createSinkServer, validateAlertPayload } from "../alert-webhook-sink.mjs";

const valid = () => ({
  version: "4",
  status: "firing",
  receiver: "resolveiq-webhook",
  alerts: [{ status: "firing", labels: { alertname: "ResolveIQApiDown", severity: "critical" }, annotations: { summary: "API down" } }],
});

test("valid Alertmanager v4 payloads pass validation", () => {
  assert.deepEqual(validateAlertPayload(valid()), { ok: true });
});

test("malformed payloads are rejected with a specific reason", () => {
  assert.equal(validateAlertPayload(null).ok, false);
  assert.match(validateAlertPayload({ ...valid(), version: "3" }).error, /version must be 4/);
  assert.match(validateAlertPayload({ ...valid(), alerts: {} }).error, /alerts must be an array/);
  assert.match(validateAlertPayload({ ...valid(), alerts: [{}] }).error, /status must be a string/);
  assert.match(validateAlertPayload({ ...valid(), alerts: [{ status: "firing" }] }).error, /labels must be an object/);
});

async function request(port, method, path, body) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, method, path, headers: { "content-type": "application/json" } }, res => {
      let data = "";
      res.on("data", c => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, body: data ? JSON.parse(data) : null }));
    });
    req.on("error", reject);
    if (body !== undefined) req.write(typeof body === "string" ? body : JSON.stringify(body));
    req.end();
  });
}

test("webhook sink accepts valid deliveries, logs them and rejects invalid ones", async () => {
  const logs = [];
  const server = createSinkServer({ log: line => logs.push(JSON.parse(line)) });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    assert.deepEqual(await request(port, "GET", "/healthz"), { status: 200, body: { status: "ok" } });
    const ok = await request(port, "POST", "/alerts", valid());
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body, { received: 1 });
    assert.equal(logs[0].msg, "alertmanager_webhook_received");
    assert.deepEqual(logs[0].alertnames, ["ResolveIQApiDown"]);

    assert.equal((await request(port, "POST", "/alerts", "{not json")).status, 400);
    assert.equal((await request(port, "POST", "/alerts", { version: "3", alerts: [] })).status, 422);
    assert.equal((await request(port, "GET", "/unknown")).status, 404);
  } finally {
    await new Promise(resolve => server.close(resolve));
  }
});
