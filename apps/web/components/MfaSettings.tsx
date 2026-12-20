"use client";
import { useEffect, useState } from "react";
import { api, post } from "../lib/api";
import { Button, Card, ErrorBox, useToast } from "./ui";

/** TOTP enrollment / management. Secrets and recovery codes are never logged or put in the URL. */
export default function MfaSettings() {
  const toast = useToast();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [mode, setMode] = useState<"idle" | "enroll" | "codes">("idle");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [uri, setUri] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => { try { const s = await api("/auth/mfa/status"); setEnabled(!!s.enabled); } catch (e: any) { setErr(e.message); } };
  useEffect(() => { load(); }, []);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr(""); try { await fn(); } catch (e: any) { setErr(e.message); } finally { setBusy(false); } };
  const secret = uri ? new URL(uri).searchParams.get("secret") || "" : "";
  const canManage = !!password && code.length === 6;

  return <Card className="space-y-3">
    <div className="flex items-center justify-between">
      <h3 className="font-semibold">Two-factor authentication</h3>
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${enabled ? "bg-green-100 text-green-800" : "bg-slate-100 text-slate-600"}`}>{enabled === null ? "…" : enabled ? "Enabled" : "Disabled"}</span>
    </div>
    <ErrorBox msg={err} />

    {mode === "codes" ? <div aria-live="polite">
      <p className="text-sm">Save these recovery codes now — they are shown <strong>once</strong>. Each code works once.</p>
      <div className="my-3 grid grid-cols-2 gap-1 rounded bg-slate-100 p-3 font-mono text-sm dark:bg-slate-800">{codes.map(c => <span key={c}>{c}</span>)}</div>
      <Button onClick={() => { setMode("idle"); setCodes([]); setPassword(""); setCode(""); load(); toast("Recovery codes updated"); }}>I saved them</Button>
    </div> : mode === "enroll" ? <div className="space-y-2">
      <p className="text-sm text-slate-600 dark:text-slate-400">Add this account to your authenticator app. Enter the secret manually (or paste the URI where supported). Never share it.</p>
      <div className="rounded bg-slate-100 p-2 text-xs break-all dark:bg-slate-800">
        <div>Secret: <span className="font-mono">{secret}</span></div>
        <div className="mt-1">URI: <span className="font-mono">{uri}</span></div>
      </div>
      <label className="block text-sm">6-digit code<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} /></label>
      <Button disabled={busy || code.length !== 6} onClick={() => run(async () => {
        const out = await post("/auth/mfa/activate", { code });
        setCodes(out.recoveryCodes || []); setMode("codes");
      })}>Verify and enable</Button>
    </div> : <div className="space-y-2">
      <p className="text-sm text-slate-600 dark:text-slate-400">{enabled ? "MFA is on. Re-authenticate to change it." : "Protect your account with an authenticator app (TOTP)."}</p>
      <label className="block text-sm">Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      {enabled && <label className="block text-sm">6-digit code<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} /></label>}
      <div className="flex flex-wrap gap-2">
        {!enabled ? <Button disabled={busy || !password} onClick={() => run(async () => {
          const out = await post("/auth/mfa/enroll", { password });
          setUri(out.otpauthUri); setCode(""); setMode("enroll");
        })}>Enable MFA</Button> : <>
          <Button variant="secondary" disabled={busy || !canManage} onClick={() => run(async () => {
            const out = await post("/auth/mfa/recovery-codes/regenerate", { password, code });
            setCodes(out.recoveryCodes || []); setMode("codes");
          })}>Regenerate recovery codes</Button>
          <Button variant="danger" disabled={busy || !canManage} onClick={() => run(async () => {
            await post("/auth/mfa/disable", { password, code });
            setEnabled(false); setPassword(""); setCode(""); toast("MFA disabled");
          })}>Disable MFA</Button>
        </>}
      </div>
    </div>}
  </Card>;
}
