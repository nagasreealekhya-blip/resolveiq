// Live idempotency probe (10/10 Phase 2) against a running API.
//   POST /service-requests twice with the same Idempotency-Key + payload
//   -> identical response id (handler executed once, response replayed);
//   same key + different payload -> 409;
//   no key -> executes normally (backwards compatible).
// Cleans up the created request afterwards. Usage: API=http://localhost:4000/api/v1 node scripts/idempotency-probe.mjs
const B = process.env.API || "http://localhost:4000/api/v1";
let failures = 0;
const check = (name, ok, detail = "") => { console.log(`${ok ? "PASS" : "FAIL"} ${name} ${detail}`); if (!ok) failures++; };

async function call(method, path, { body, cookie, key } = {}) {
  const r = await fetch(B + path, {
    method,
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}), ...(key ? { "Idempotency-Key": key } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const d = await r.json().catch(() => ({}));
  return { status: r.status, data: d, headers: r.headers };
}
const cookieOf = (h) => (h.get("set-cookie") || "").match(/[^,;]+=[^;,]+/g).filter(p => p.includes("_token")).join("; ");

const login = await call("POST", "/auth/login", { body: { email: "admin@resolveiq.local", password: "Admin@12345" } });
check("admin login", login.status === 200 || login.status === 201);
const cookie = cookieOf(login.headers);
const stamp = Date.now();
const key = `probe-${stamp}`;
const payload = { title: `idempotency-probe ${stamp}`, description: "throwaway", category: "General" };

const first = await call("POST", "/service-requests", { body: payload, cookie, key });
check("first create with key -> 201", first.status === 201, `status=${first.status} id=${first.data?.id}`);
const replay = await call("POST", "/service-requests", { body: payload, cookie, key });
check("replay with same key+payload -> same id, no duplicate", replay.status === 201 && replay.data?.id === first.data?.id && !!first.data?.id, `status=${replay.status} id=${replay.data?.id}`);

const clash = await call("POST", "/service-requests", { body: { ...payload, title: "different payload" }, cookie, key });
check("same key + different payload -> 409", clash.status === 409, `status=${clash.status}`);

const noKey = await call("POST", "/service-requests", { body: { ...payload, title: payload.title + " (no key)" }, cookie });
check("no key -> executes normally (new id)", noKey.status === 201 && noKey.data?.id && noKey.data.id !== first.data?.id, `status=${noKey.status}`);

for (const id of [first.data?.id, noKey.data?.id]) {
  if (id) await call("DELETE", `/service-requests/${id}`, { cookie });
}
console.log(failures === 0 ? "IDEMPOTENCY PROBE PASS" : `IDEMPOTENCY PROBE FAILED (${failures})`);
process.exit(failures === 0 ? 0 : 1);
