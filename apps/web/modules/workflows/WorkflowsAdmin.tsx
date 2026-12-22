"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CONDITION_FIELDS, CONDITION_OPS, PRIORITIES, WORKFLOW_ACTIONS, WORKFLOW_TRIGGERS,
} from "@resolveiq/shared";
import { api, post, patch, del } from "../../lib/api";
import { Card, Button, Badge, Spinner, ErrorBox, useToast, fmtDate } from "../../components/ui";
import type { WorkflowActionType, WorkflowCondition, WorkflowTrigger } from "./types";

/**
 * Admin UI for the workflow engine. The engine itself is allowlisted on the server;
 * this form only builds the declarative JSON rule (never code). The vocabulary is
 * imported from @resolveiq/shared so options cannot drift from server validation.
 */
export default function WorkflowsAdmin() {
  const qc = useQueryClient(); const toast = useToast();
  const [form, setForm] = useState<any>({ name: "", trigger: WORKFLOW_TRIGGERS[0], condField: "", condValue: "", action: WORKFLOW_ACTIONS[0], teamId: "", priority: "HIGH", to: "", subject: "", message: "", enabled: true });
  const [error, setError] = useState("");
  const set = (k: string, v: any) => setForm((f: any) => ({ ...f, [k]: v }));
  const rules = useQuery({ queryKey: ["workflows"], queryFn: () => api("/workflows?limit=100") });
  const runs = useQuery({ queryKey: ["workflow-runs"], queryFn: () => api("/workflows/runs?limit=10") });
  const teams = useQuery({ queryKey: ["teams"], queryFn: () => api("/teams?limit=100") });
  const refresh = () => { qc.invalidateQueries({ queryKey: ["workflows"] }); qc.invalidateQueries({ queryKey: ["workflow-runs"] }); };

  const actionParams = () => {
    if (form.action === "assign_team") return { teamId: form.teamId };
    if (form.action === "set_priority") return { priority: form.priority };
    if (form.action === "send_email") return { to: form.to, subject: form.subject };
    if (form.action === "audit_event") return { message: form.message || "Workflow action" };
    if (form.action === "notify_manager") return { message: form.message || undefined };
    return {};
  };
  const create = async () => {
    setError("");
    try {
      const conditions: WorkflowCondition[] = form.condField && form.condValue
        ? [{ field: form.condField as WorkflowCondition["field"], op: CONDITION_OPS[0], value: form.condValue }]
        : [];
      await post("/workflows", {
        name: form.name,
        trigger: form.trigger as WorkflowTrigger,
        conditions,
        actions: [{ type: form.action as WorkflowActionType, params: actionParams() }],
        enabled: form.enabled,
      });
      toast("Workflow created"); setForm((f: any) => ({ ...f, name: "" })); refresh();
    } catch (e: any) { setError(e.message); }
  };

  if (rules.isLoading) return <Spinner />;
  if (rules.error) return <ErrorBox msg={(rules.error as any).message} />;
  const list: any[] = rules.data?.data ?? [];
  const runList: any[] = runs.data?.data ?? [];

  return <div className="space-y-4">
    <h1 className="text-2xl font-bold">Workflow Automation</h1>
    <ErrorBox msg={error} />
    <Card>
      <h2 className="font-semibold mb-3">New rule</h2>
      <div className="grid md:grid-cols-2 gap-3">
        <label className="text-sm">Name
          <input id="wf-name" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.name} onChange={e => set("name", e.target.value)} />
        </label>
        <label className="text-sm">Trigger
          <select id="wf-trigger" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.trigger} onChange={e => set("trigger", e.target.value)}>
            {WORKFLOW_TRIGGERS.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </label>
        <label className="text-sm">Condition field (optional)
          <select id="wf-cond-field" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.condField} onChange={e => set("condField", e.target.value)}>
            <option value="">Always run</option>
            {CONDITION_FIELDS.map(f => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
        <label className="text-sm">Condition value
          <input id="wf-cond-value" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.condValue} onChange={e => set("condValue", e.target.value)} placeholder="e.g. HIGH" />
        </label>
        <label className="text-sm">Action
          <select id="wf-action" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.action} onChange={e => set("action", e.target.value)}>
            {WORKFLOW_ACTIONS.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </label>
        {form.action === "assign_team" && <label className="text-sm">Team
          <select id="wf-team" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.teamId} onChange={e => set("teamId", e.target.value)}>
            <option value="">Select a team</option>
            {(teams.data?.data ?? []).map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>}
        {form.action === "set_priority" && <label className="text-sm">Priority
          <select id="wf-priority" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.priority} onChange={e => set("priority", e.target.value)}>
            {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </label>}
        {form.action === "send_email" && <>
          <label className="text-sm">To
            <input id="wf-to" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.to} onChange={e => set("to", e.target.value)} />
          </label>
          <label className="text-sm">Subject
            <input id="wf-subject" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.subject} onChange={e => set("subject", e.target.value)} />
          </label>
        </>}
        {(form.action === "audit_event" || form.action === "notify_manager") && <label className="text-sm">Message
          <input id="wf-message" className="mt-1 w-full rounded border px-2 py-1 dark:bg-slate-800" value={form.message} onChange={e => set("message", e.target.value)} />
        </label>}
      </div>
      <div className="mt-3 flex items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4" checked={form.enabled} onChange={e => set("enabled", e.target.checked)} /> Enabled</label>
        <Button onClick={create} disabled={!form.name}>Create rule</Button>
      </div>
    </Card>

    <Card>
      <h2 className="font-semibold mb-2">Rules</h2>
      {!list.length && <p className="text-sm text-slate-600 dark:text-slate-400">No automation rules yet.</p>}
      <table className="w-full text-sm">
        <caption className="sr-only">Automation rules</caption>
        <thead><tr className="text-left text-slate-500"><th scope="col">Name</th><th scope="col">Trigger</th><th scope="col">Actions</th><th scope="col">Runs</th><th scope="col">Enabled</th><th scope="col">Manage</th></tr></thead>
        <tbody>{list.map((r: any) => <tr key={r.id} className="border-t dark:border-slate-800">
          <td className="py-1">{r.name}</td>
          <td>{r.trigger}</td>
          <td>{(r.actions ?? []).map((a: any) => a.type).join(", ")}</td>
          <td>{r._count?.runs ?? 0}</td>
          <td><Badge value={r.enabled ? "ACTIVE" : "DISABLED"} /></td>
          <td className="space-x-2">
            <Button variant="secondary" onClick={async () => { await patch(`/workflows/${r.id}`, { enabled: !r.enabled }); refresh(); }}>{r.enabled ? "Disable" : "Enable"}</Button>
            <Button variant="secondary" onClick={async () => { await del(`/workflows/${r.id}`); toast("Workflow deleted"); refresh(); }}>Delete</Button>
          </td>
        </tr>)}</tbody>
      </table>
    </Card>

    <Card>
      <h2 className="font-semibold mb-2">Recent runs</h2>
      {!runList.length && <p className="text-sm text-slate-600 dark:text-slate-400">No runs yet.</p>}
      <ul className="text-sm space-y-1">{runList.map((r: any) => <li key={r.id} className="flex flex-wrap items-center gap-2 border-b py-1 dark:border-slate-800">
        <Badge value={r.status} /> <span className="font-medium">{r.rule?.name}</span> <span className="text-slate-500">{r.trigger}</span> <span className="text-slate-500">{fmtDate(r.createdAt)}</span>
        {r.error && <span className="text-red-600">{r.error}</span>}
      </li>)}</ul>
    </Card>
  </div>;
}
