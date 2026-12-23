// Static checks for operational configs (edge proxy, SLO rules, Alertmanager).
// These catch missing directives early on hosts without nginx/promtool/amtool;
// CI additionally runs the real promtool / amtool checks in the docker job.

export function checkEdge(text) {
  const errors = [];
  if (!/^\s*events\s*\{/m.test(text)) errors.push("missing events block");
  if (!/^\s*http\s*\{/m.test(text)) errors.push("missing http block");
  const zones = [];
  for (const m of text.matchAll(/limit_req_zone\s+\S+\s+zone=([a-z0-9_]+):[^;]*\s+rate=([0-9]+r\/[sm]);/g)) {
    zones.push({ name: m[1], rate: m[2] });
  }
  if (!zones.length) errors.push("missing limit_req_zone");
  const authZone = zones.find(z => z.name === "riq_edge_auth");
  const apiZone = zones.find(z => z.name === "riq_edge_api");
  if (!authZone) errors.push("missing auth rate-limit zone riq_edge_auth");
  if (!apiZone) errors.push("missing API rate-limit zone riq_edge_api");
  if (authZone && apiZone) {
    const perMin = rate => {
      const n = Number(rate.replace(/r\/(s|m)$/, ""));
      return rate.endsWith("/s") ? n * 60 : n;
    };
    if (perMin(authZone.rate) >= perMin(apiZone.rate)) errors.push("auth rate limit must be stricter than API rate limit");
  }
  if (!/limit_req\s+zone=riq_edge_auth\s+burst=\d+/.test(text)) errors.push("missing auth location limit_req");
  if (!/limit_req\s+zone=riq_edge_api\s+burst=\d+/.test(text)) errors.push("missing API location limit_req");
  if (!/limit_req_status\s+429;/.test(text)) errors.push("limit_req_status 429 missing");
  if (!/limit_conn_zone\s+/.test(text) || !/limit_conn\s+\S+\s+\d+;/.test(text)) errors.push("missing connection limit");
  if (!/client_max_body_size\s+10m;/.test(text)) errors.push("client_max_body_size 10m missing");
  if (!/proxy_pass\s+http:\/\/resolveiq_api;/.test(text) || !/proxy_pass\s+http:\/\/resolveiq_web;/.test(text)) errors.push("missing upstream proxy_pass");
  const opens = (text.match(/\{/g) || []).length;
  const closes = (text.match(/\}/g) || []).length;
  if (opens !== closes) errors.push("unbalanced braces");
  const summary = zones.map(z => `${z.name}=${z.rate}`).join(", ") || "no zones";
  return { errors, zones, summary };
}

export function checkSloRules(text) {
  const errors = [];
  const recording = [...text.matchAll(/-\s+record:\s+([A-Za-z0-9_:]+)/g)].map(m => m[1]);
  const alerts = [...text.matchAll(/-\s+alert:\s+([A-Za-z0-9_]+)/g)].map(m => m[1]);
  const requiredRecording = [
    "sli:http_availability:ratio_rate5m", "sli:http_availability:ratio_rate30m",
    "sli:http_availability:ratio_rate1h", "sli:http_availability:ratio_rate6h",
    "sli:http_latency:ratio_under_3000ms_rate5m",
  ];
  const requiredAlerts = ["ResolveIQAvailabilityFastBurn", "ResolveIQAvailabilitySlowBurn", "ResolveIQLatencyFastBurn"];
  for (const name of requiredRecording) if (!recording.includes(name)) errors.push(`missing recording rule ${name}`);
  for (const name of requiredAlerts) if (!alerts.includes(name)) errors.push(`missing alert ${name}`);
  if (!/http_requests_total\{status!~"5\.\."\}/.test(text)) errors.push("availability SLI must exclude 5xx using http_requests_total");
  if (!/http_request_duration_ms_bucket/.test(text)) errors.push("latency SLI must use http_request_duration_ms_bucket");
  if (!/14\.4\s*\*\s*0\.005/.test(text)) errors.push("fast burn threshold 14.4x missing");
  if (!/6\s*\*\s*0\.005/.test(text)) errors.push("slow burn threshold 6x missing");
  if (!/slo:http_availability:error_budget_ratio/.test(text)) errors.push("error budget recording rule missing");
  if (alerts.length && !/for:\s*\d+[smh]/.test(text)) errors.push("alerts must declare a for duration");
  // Every alert should carry severity + runbook guidance.
  const blocks = text.split(/-\s+alert:/).slice(1);
  for (const block of blocks) {
    const name = block.trim().split(/[:\s]/)[0];
    if (!/severity:\s*(critical|warning)/.test(block)) errors.push(`alert ${name} missing severity label`);
    if (!/runbook:/.test(block)) errors.push(`alert ${name} missing runbook annotation`);
  }
  const opens = (text.match(/\{/g) || []).length;
  const closes = (text.match(/\}/g) || []).length;
  if (opens !== closes) errors.push("unbalanced braces");
  return { errors, recording, alerts };
}

export function checkAlerts(text) {
  const errors = [];
  if (!/^groups:/m.test(text)) errors.push("missing groups block");
  const alerts = [...text.matchAll(/-\s+alert:\s+([A-Za-z0-9_]+)/g)].map(m => m[1]);
  const required = [
    "ResolveIQApiDown", "ResolveIQDatabaseDown", "ResolveIQHighErrorRate",
    "ResolveIQSlowRequests", "ResolveIQSlaBreaches", "ResolveIQRedisDown",
    "ResolveIQWorkflowDeadLetter", "ResolveIQWorkflowPermanentFailure",
  ];
  for (const name of required) if (!alerts.includes(name)) errors.push(`missing alert ${name}`);
  for (const name of alerts) {
    if (alerts.indexOf(name) !== alerts.lastIndexOf(name)) errors.push(`duplicate alert ${name}`);
  }
  const blocks = text.split(/-\s+alert:/).slice(1);
  for (const block of blocks) {
    const name = block.trim().split(/[:\s]/)[0];
    if (!/expr:/.test(block)) errors.push(`alert ${name} missing expr`);
    if (!/for:\s*\d+[smh]/.test(block)) errors.push(`alert ${name} missing for duration`);
    if (!/severity:\s*(critical|warning)/.test(block)) errors.push(`alert ${name} missing severity label`);
    if (!/summary:/.test(block)) errors.push(`alert ${name} missing summary annotation`);
    if (!/description:/.test(block)) errors.push(`alert ${name} missing description annotation`);
    if (!/runbook:/.test(block)) errors.push(`alert ${name} missing runbook annotation`);
  }
  const blockOf = name => blocks.find(block => block.trim().split(/\s/)[0] === name) || "";
  const metricChecks = [
    ["ResolveIQDatabaseDown", "resolveiq_database_up"],
    ["ResolveIQRedisDown", "resolveiq_redis_up"],
    ["ResolveIQWorkflowDeadLetter", "workflow_runs_total"],
    ["ResolveIQWorkflowPermanentFailure", "workflow_runs_total"],
  ];
  for (const [name, metric] of metricChecks) {
    if (alerts.includes(name) && !blockOf(name).includes(metric)) {
      errors.push(`alert ${name} must reference ${metric}`);
    }
  }
  const opens = (text.match(/\{/g) || []).length;
  const closes = (text.match(/\}/g) || []).length;
  if (opens !== closes) errors.push("unbalanced braces");
  return { errors, alerts };
}

/**
 * Deploy workflow provenance: every pushed image build must request in-toto
 * provenance + SBOM attestations, and a GitHub-signed attestation must cover
 * each build digest. Requires id-token/attestations permissions.
 */
export function checkDeployProvenance(text) {
  const errors = [];
  if (!/id-token:\s*write/.test(text)) errors.push("missing id-token: write permission");
  if (!/attestations:\s*write/.test(text)) errors.push("missing attestations: write permission");
  const builds = (text.match(/uses:\s*docker\/build-push-action@/g) || []).length;
  const attestations = (text.match(/uses:\s*actions\/attest-build-provenance@/g) || []).length;
  const provenance = (text.match(/provenance:\s*true/g) || []).length;
  const sbom = (text.match(/sbom:\s*true/g) || []).length;
  const digests = (text.match(/subject-digest:/g) || []).length;
  const names = (text.match(/subject-name:/g) || []).length;
  if (builds === 0) errors.push("no docker/build-push-action build steps");
  if (attestations === 0) errors.push("no actions/attest-build-provenance steps");
  if (provenance < builds) errors.push(`provenance enabled on ${provenance}/${builds} builds`);
  if (sbom < builds) errors.push(`sbom enabled on ${sbom}/${builds} builds`);
  if (digests < attestations) errors.push(`subject-digest present on ${digests}/${attestations} attestations`);
  if (names < attestations) errors.push(`subject-name present on ${names}/${attestations} attestations`);
  return { errors, builds, attestations };
}

/**
 * PgBouncer config for multi-instance deployments: transaction pooling only,
 * explicit client/server ceilings, Prisma's startup parameters ignored, and a
 * real auth method. See ops/pgbouncer/README.md for the reasoning.
 */
export function checkPgbouncer(text) {
  const errors = [];
  const section = name => {
    const m = new RegExp(`^\\[${name}\\]`, "m").exec(text);
    return m ? text.slice(m.index + m[0].length).split(/^\[/m)[0] : null;
  };
  const databases = section("databases");
  const main = section("pgbouncer");
  if (databases === null) errors.push("missing [databases] section");
  if (main === null) return { errors: [...errors, "missing [pgbouncer] section"], poolMode: null, defaultPoolSize: null, maxClientConn: null };
  const value = key => (new RegExp(`^\\s*${key}\\s*=\\s*(\\S+)`, "m").exec(main) || [])[1] ?? null;
  const poolMode = value("pool_mode");
  const defaultPoolSize = Number(value("default_pool_size"));
  const maxClientConn = Number(value("max_client_conn"));
  const authType = value("auth_type");
  if (poolMode !== "transaction") errors.push(`pool_mode must be transaction (got ${poolMode ?? "none"})`);
  if (!value("default_pool_size")) errors.push("missing default_pool_size");
  else if (!(defaultPoolSize > 0 && defaultPoolSize <= 25)) errors.push(`default_pool_size must be 1-25 (got ${defaultPoolSize})`);
  if (!value("max_client_conn")) errors.push("missing max_client_conn");
  if (!value("listen_port")) errors.push("missing listen_port");
  if (!value("reserve_pool_size")) errors.push("missing reserve_pool_size");
  if (!authType) errors.push("missing auth_type");
  else if (/^(trust|plain)$/i.test(authType)) errors.push(`auth_type ${authType} is insecure`);
  const ignored = value("ignore_startup_parameters") || "";
  if (!ignored.includes("extra_float_digits")) errors.push("ignore_startup_parameters must include extra_float_digits (Prisma sends it)");
  return { errors, poolMode, defaultPoolSize: Number.isFinite(defaultPoolSize) ? defaultPoolSize : null, maxClientConn: Number.isFinite(maxClientConn) ? maxClientConn : null };
}

export function checkAlertmanager(text) {
  const errors = [];
  if (!/^route:/m.test(text)) errors.push("missing route block");
  if (!/^receivers:/m.test(text)) errors.push("missing receivers block");
  const receiverMatch = /receiver:\s*"?([A-Za-z0-9_-]+)"?/.exec(text);
  const urlMatch = /url:\s*"?([^"\s]+)"?/.exec(text);
  const nameMatches = [...text.matchAll(/^\s*-\s+name:\s*"?([A-Za-z0-9_-]+)"?/gm)].map(m => m[1]);
  if (!urlMatch) errors.push("missing webhook receiver url");
  if (!/severity\s*=\s*"critical"/.test(text)) errors.push("missing critical route matcher");
  if (!/severity\s*=\s*"warning"/.test(text)) errors.push("missing warning route matcher");
  if (!/inhibit_rules:/.test(text)) errors.push("missing inhibit_rules");
  if (!/send_resolved:\s*true/.test(text)) errors.push("webhook should send_resolved: true");
  const receiverName = receiverMatch?.[1];
  if (receiverName && nameMatches.length && !nameMatches.includes(receiverName)) errors.push(`route receiver ${receiverName} is not defined`);
  return { errors, receiver: receiverName || null, webhookUrl: urlMatch?.[1] || null };
}
