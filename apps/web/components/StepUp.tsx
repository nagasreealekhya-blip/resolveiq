"use client";
import { useState } from "react";
import { post } from "../lib/api";
import { Button, ErrorBox, Modal } from "./ui";

/**
 * Re-authentication prompt for sensitive admin actions guarded by @RequireStepUp().
 * The short-lived grant is returned to the caller, which sends it as `x-step-up-token`.
 * When MFA is enabled the API requires the TOTP code as well (left optional here so
 * deployments without MFA are not forced to enter one).
 */
export function StepUpModal({ open, reason, onClose, onGranted }: { open: boolean; reason?: string; onClose: () => void; onGranted: (token: string) => void }) {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr("");
    try {
      const out = await post("/auth/step-up", { password, ...(code ? { code } : {}) });
      setPassword(""); setCode(""); onGranted(out.stepUpToken); onClose();
    } catch (e: any) { setErr(e.message); } finally { setBusy(false); }
  };
  return <Modal open={open} onClose={onClose} title="Re-authenticate">
    <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">{reason || "This action requires a recent re-authentication."}</p>
    <ErrorBox msg={err} />
    <div className="space-y-2">
      <label className="block text-sm">Password<input type="password" autoComplete="current-password" value={password} onChange={e => setPassword(e.target.value)} /></label>
      <label className="block text-sm">Authenticator code (only if MFA is enabled)<input inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ""))} /></label>
      <div className="flex justify-end gap-2 pt-2">
        <Button variant="secondary" onClick={onClose}>Cancel</Button>
        <Button disabled={busy || !password} onClick={submit}>Confirm</Button>
      </div>
    </div>
  </Modal>;
}
