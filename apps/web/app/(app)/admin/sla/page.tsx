"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, patch, del } from "../../../../lib/api";
import { Button, Card, Modal, Skeleton, Empty, ErrorBox, Field, ConfirmDialog, useToast } from "../../../../components/ui";

/**
 * SLA administration, bespoke rather than the generic CRUD form:
 * - policies are grouped (basics / targets / applicability) with help text and
 *   inline validation for the fields the server actually enforces;
 * - holidays (skipped by business-hours deadlines) are managed next to them.
 * Both dialogs use the shared focus-managed Modal, and every row action is named
 * per record.
 */

const POLICY_PRIORITIES = ["", "CRITICAL", "HIGH", "MEDIUM", "LOW"] as const;
const fmtDay = (d: any) => (d ? new Date(d).toLocaleDateString() : "—");
const num = (v: any) => (v === "" || v === undefined || v === null ? "" : String(v));

type PolicyForm = { name: string; description: string; priority: string; categoryId: string; responseMinutes: string; resolutionMinutes: string; businessHoursOnly: boolean; timezone: string; isActive: boolean };

function PoliciesSection({ categories }: { categories: any[] }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["sla-policies"], queryFn: () => api("/sla/policies?limit=100") });
  const rows: any[] = q.data?.data || [];
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<PolicyForm>(emptyPolicy());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteFor, setDeleteFor] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);

  function emptyPolicy(): PolicyForm {
    return { name: "", description: "", priority: "", categoryId: "", responseMinutes: "60", resolutionMinutes: "480", businessHoursOnly: true, timezone: "", isActive: true };
  }
  const openCreate = () => { setEditing(null); setForm(emptyPolicy()); setErrors({}); setServerError(""); setOpen(true); };
  const openEdit = (r: any) => {
    setEditing(r);
    setForm({
      name: r.name || "", description: r.description || "", priority: r.priority || "", categoryId: r.categoryId || "",
      responseMinutes: num(r.responseMinutes), resolutionMinutes: num(r.resolutionMinutes),
      businessHoursOnly: !!r.businessHoursOnly, timezone: r.timezone || "", isActive: r.isActive !== false,
    });
    setErrors({}); setServerError(""); setOpen(true);
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.name.trim()) e.name = "Name is required";
    for (const k of ["responseMinutes", "resolutionMinutes"] as const) {
      const n = Number(form[k]);
      if (form[k].trim() === "" || !Number.isInteger(n) || n < 0) e[k] = "Enter a whole number of minutes (0 or more)";
    }
    if (!e.responseMinutes && !e.resolutionMinutes && Number(form.resolutionMinutes) < Number(form.responseMinutes)) {
      e.resolutionMinutes = "Resolution target must be at least the response target";
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async (ev: any) => {
    ev.preventDefault();
    if (!validate()) return;
    setSaving(true); setServerError("");
    const payload: any = {
      name: form.name.trim(), description: form.description.trim(), responseMinutes: Number(form.responseMinutes),
      resolutionMinutes: Number(form.resolutionMinutes), businessHoursOnly: form.businessHoursOnly, isActive: form.isActive,
      // Explicit nulls so clearing an optional field in the edit dialog actually clears it
      // (omitting the key would leave the stored value unchanged).
      priority: form.priority || null, timezone: form.timezone.trim() || null, categoryId: form.categoryId || null,
    };
    try {
      if (editing) await patch(`/sla/policies/${editing.id}`, payload); else await post("/sla/policies", payload);
      toast(editing ? "Policy updated" : "Policy created");
      setOpen(false); qc.invalidateQueries({ queryKey: ["sla-policies"] });
    } catch (e: any) { setServerError(e.message); } finally { setSaving(false); }
  };

  const remove = async () => {
    if (!deleteFor) return;
    setDeleting(true);
    try { await del(`/sla/policies/${deleteFor.id}`); toast("Policy deleted"); qc.invalidateQueries({ queryKey: ["sla-policies"] }); setDeleteFor(null); }
    catch (e: any) { toast(e.message); } finally { setDeleting(false); }
  };

  return <section aria-labelledby="sla-policies-heading">
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 id="sla-policies-heading" className="text-2xl font-bold">SLA Policies</h1>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">Response and resolution targets applied to incidents. A policy with no priority is the default when no more specific policy matches.</p>
      </div>
      <Button onClick={openCreate}>+ New policy</Button>
    </div>
    <Card className="overflow-x-auto p-0">
      {q.isLoading ? <Skeleton /> : q.isError ? <div className="p-4">
        <ErrorBox msg={`Could not load SLA policies: ${(q.error as any)?.message || "request failed"}`} />
        <Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>
      </div> : rows.length === 0 ? <Empty msg="No SLA policies yet" /> :
        <table className="w-full text-sm">
          <caption className="sr-only">SLA policies</caption>
          <thead><tr className="border-b text-left text-slate-600 dark:border-slate-800">
            {["Name", "Priority", "Response", "Resolution", "Business hours", "Active", "Actions"].map(h => <th key={h} scope="col" className="px-4 py-3">{h}</th>)}
          </tr></thead>
          <tbody>{rows.map((r: any) => <tr key={r.id} className="border-b hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50">
            <td className="px-4 py-3"><div className="font-medium">{r.name}</div>{r.description && <div className="max-w-md text-xs text-slate-600">{r.description}</div>}</td>
            <td className="px-4 py-3">{r.priority || "Default"}</td>
            <td className="px-4 py-3">{r.responseMinutes} min</td>
            <td className="px-4 py-3">{r.resolutionMinutes} min</td>
            <td className="px-4 py-3">{r.businessHoursOnly ? "Yes" : "No"}</td>
            <td className="px-4 py-3">{r.isActive ? "Yes" : "No"}</td>
            <td className="whitespace-nowrap px-4 py-3">
              <Button variant="ghost" aria-label={`Edit SLA policy ${r.name}`} onClick={() => openEdit(r)}>Edit</Button>
              <Button variant="ghost" aria-label={`Delete SLA policy ${r.name}`} onClick={() => setDeleteFor(r)}>Delete</Button>
            </td>
          </tr>)}</tbody>
        </table>}
    </Card>

    <Modal open={open} onClose={() => setOpen(false)} title={editing ? `Edit SLA policy — ${editing.name}` : "New SLA policy"}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <ErrorBox msg={serverError} />
        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">Basics</legend>
          <Field label="Name" required error={errors.name}>
            <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} aria-required="true" />
          </Field>
          <Field label="Description">
            <textarea rows={2} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
          </Field>
          <Field label="Active">
            <input type="checkbox" className="h-4 w-4" checked={form.isActive} onChange={e => setForm({ ...form, isActive: e.target.checked })} />
          </Field>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">Targets</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Response minutes" required error={errors.responseMinutes}>
              <input type="number" min={0} step={1} inputMode="numeric" value={form.responseMinutes} onChange={e => setForm({ ...form, responseMinutes: e.target.value })} />
            </Field>
            <Field label="Resolution minutes" required error={errors.resolutionMinutes}>
              <input type="number" min={0} step={1} inputMode="numeric" value={form.resolutionMinutes} onChange={e => setForm({ ...form, resolutionMinutes: e.target.value })} />
            </Field>
          </div>
          <div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input type="checkbox" className="h-4 w-4" checked={form.businessHoursOnly} onChange={e => setForm({ ...form, businessHoursOnly: e.target.checked })} />
              Business hours only
            </label>
            <p className="mt-1 text-xs text-slate-600">When checked, the clock runs only Mon–Fri 09:00–18:00 in the server timezone and skips configured holidays.</p>
          </div>
          <Field label="Timezone label">
            <input value={form.timezone} onChange={e => setForm({ ...form, timezone: e.target.value })} placeholder="Asia/Kolkata" />
          </Field>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-sm font-semibold">Applies to</legend>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Priority">
              <select value={form.priority} onChange={e => setForm({ ...form, priority: e.target.value })}>
                {POLICY_PRIORITIES.map(p => <option key={p || "default"} value={p}>{p || "Default (any priority)"}</option>)}
              </select>
            </Field>
            <Field label="Category">
              <select value={form.categoryId} onChange={e => setForm({ ...form, categoryId: e.target.value })}>
                <option value="">Any category</option>
                {categories.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
          </div>
        </fieldset>

        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </form>
    </Modal>

    <ConfirmDialog open={!!deleteFor} title="Delete SLA policy?" message={`Delete "${deleteFor?.name || "this policy"}"? Incidents keep their existing deadlines.`} busy={deleting} onConfirm={remove} onCancel={() => setDeleteFor(null)} />
  </section>;
}

type HolidayForm = { date: string; name: string; region: string };

function HolidaysSection() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["sla-holidays"], queryFn: () => api("/sla/holidays?limit=100") });
  const rows: any[] = q.data?.data || [];
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<any>(null);
  const [form, setForm] = useState<HolidayForm>({ date: "", name: "", region: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleteFor, setDeleteFor] = useState<any>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreate = () => { setEditing(null); setForm({ date: "", name: "", region: "" }); setErrors({}); setServerError(""); setOpen(true); };
  const openEdit = (r: any) => {
    setEditing(r); setForm({ date: new Date(r.date).toISOString().slice(0, 10), name: r.name || "", region: r.region || "" });
    setErrors({}); setServerError(""); setOpen(true);
  };

  const submit = async (ev: any) => {
    ev.preventDefault();
    const e: Record<string, string> = {};
    if (!form.date) e.date = "Date is required";
    if (!form.name.trim()) e.name = "Name is required";
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true); setServerError("");
    const payload: any = { date: form.date, name: form.name.trim(), region: form.region.trim() };
    try {
      if (editing) await patch(`/sla/holidays/${editing.id}`, payload); else await post("/sla/holidays", payload);
      toast(editing ? "Holiday updated" : "Holiday added");
      setOpen(false); qc.invalidateQueries({ queryKey: ["sla-holidays"] });
    } catch (e2: any) { setServerError(e2.message); } finally { setSaving(false); }
  };

  const remove = async () => {
    if (!deleteFor) return;
    setDeleting(true);
    try { await del(`/sla/holidays/${deleteFor.id}`); toast("Holiday deleted"); qc.invalidateQueries({ queryKey: ["sla-holidays"] }); setDeleteFor(null); }
    catch (e: any) { toast(e.message); } finally { setDeleting(false); }
  };

  return <section aria-labelledby="sla-holidays-heading">
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 id="sla-holidays-heading" className="text-xl font-semibold">SLA Holidays</h2>
        <p className="mt-1 max-w-2xl text-sm text-slate-600">Dates skipped by business-hours SLA calculations.</p>
      </div>
      <Button onClick={openCreate}>+ New holiday</Button>
    </div>
    <Card className="overflow-x-auto p-0">
      {q.isLoading ? <Skeleton /> : q.isError ? <div className="p-4">
        <ErrorBox msg={`Could not load holidays: ${(q.error as any)?.message || "request failed"}`} />
        <Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>
      </div> : rows.length === 0 ? <Empty msg="No holidays configured" /> :
        <table className="w-full text-sm">
          <caption className="sr-only">SLA holidays</caption>
          <thead><tr className="border-b text-left text-slate-600 dark:border-slate-800">
            {["Date", "Name", "Region", "Actions"].map(h => <th key={h} scope="col" className="px-4 py-3">{h}</th>)}
          </tr></thead>
          <tbody>{rows.map((r: any) => <tr key={r.id} className="border-b hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50">
            <td className="px-4 py-3">{fmtDay(r.date)}</td>
            <td className="px-4 py-3">{r.name}</td>
            <td className="px-4 py-3">{r.region || "—"}</td>
            <td className="whitespace-nowrap px-4 py-3">
              <Button variant="ghost" aria-label={`Edit holiday ${r.name} on ${fmtDay(r.date)}`} onClick={() => openEdit(r)}>Edit</Button>
              <Button variant="ghost" aria-label={`Delete holiday ${r.name} on ${fmtDay(r.date)}`} onClick={() => setDeleteFor(r)}>Delete</Button>
            </td>
          </tr>)}</tbody>
        </table>}
    </Card>

    <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit holiday" : "New holiday"}>
      <form onSubmit={submit} className="space-y-3" noValidate>
        <ErrorBox msg={serverError} />
        <Field label="Date" required error={errors.date}>
          <input type="date" value={form.date} onChange={e => setForm({ ...form, date: e.target.value })} />
        </Field>
        <Field label="Holiday name" required error={errors.name}>
          <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        </Field>
        <Field label="Region">
          <input value={form.region} onChange={e => setForm({ ...form, region: e.target.value })} placeholder="IN" />
        </Field>
        <div className="flex justify-end gap-2 pt-1">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </div>
      </form>
    </Modal>

    <ConfirmDialog open={!!deleteFor} title="Delete holiday?" message={`Delete "${deleteFor?.name || "this holiday"}" (${fmtDay(deleteFor?.date)})?`} busy={deleting} onConfirm={remove} onCancel={() => setDeleteFor(null)} />
  </section>;
}

export default function SlaAdmin() {
  // Categories are a relationship on a policy; load once for both the form and future sections.
  const categories = useQuery({ queryKey: ["sla-categories"], queryFn: () => api("/categories?limit=100") });
  return <div className="space-y-10">
    <PoliciesSection categories={categories.data?.data || []} />
    <HolidaysSection />
  </div>;
}
