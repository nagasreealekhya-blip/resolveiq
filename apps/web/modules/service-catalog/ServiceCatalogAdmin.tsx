"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PRIORITIES } from "@resolveiq/shared";
import { api, post, patch, del } from "../../lib/api";
import { Button, Card, Modal, Skeleton, Empty, ErrorBox, Badge, useToast, Field, ConfirmDialog } from "../../components/ui";
import type { CatalogItem, CatalogForm } from "./types";

const ENDPOINT = "/service-catalog";
const EMPTY: CatalogForm = {
  name: "", description: "", category: "", defaultPriority: "MEDIUM", requiresApproval: false,
  fulfillmentTeamId: "", estimatedDays: "", eligibility: "", isActive: true,
};

/** Domain validation: catalog names are unique (server-enforced) and estimatedDays is a whole number. */
export function validateCatalog(form: CatalogForm): string {
  if (!form.name.trim()) return "Name is required.";
  if (!PRIORITIES.includes(form.defaultPriority as any)) return "Default priority must be one of " + PRIORITIES.join(", ") + ".";
  if (form.estimatedDays !== "") {
    const n = Number(form.estimatedDays);
    if (!Number.isInteger(n) || n < 0) return "Estimated days must be zero or a positive whole number.";
  }
  return "";
}

/** Domain module for the service catalog: list + create/edit dialog + delete confirmation. */
export default function ServiceCatalogAdmin() {
  const qc = useQueryClient(); const toast = useToast();
  const [search, setSearch] = useState(""); const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<CatalogItem | null>(null);
  const [form, setForm] = useState<CatalogForm>(EMPTY);
  const [error, setError] = useState("");
  const [deleteFor, setDeleteFor] = useState<CatalogItem | null>(null); const [deleting, setDeleting] = useState(false);

  const q = useQuery({
    queryKey: [ENDPOINT, search, page],
    queryFn: () => api(`${ENDPOINT}?search=${encodeURIComponent(search)}&page=${page}&limit=20`),
  });
  const teams = useQuery({ queryKey: ["catalog-teams"], queryFn: () => api("/teams?limit=100") });
  const teamRows: any[] = Array.isArray(teams.data) ? teams.data : ((teams.data as any)?.data || []);
  const raw: any = q.data;
  const rows: CatalogItem[] = Array.isArray(raw) ? raw : (raw?.data || []);
  const total: number = Array.isArray(raw) ? raw.length : (raw?.meta?.total || 0);
  const totalPages: number = raw?.meta?.totalPages || 1;

  const openCreate = () => { setEditing(null); setForm(EMPTY); setError(""); setOpen(true); };
  const openEdit = (c: CatalogItem) => {
    setEditing(c);
    setForm({
      name: c.name || "", description: c.description || "", category: c.category || "",
      defaultPriority: c.defaultPriority || "MEDIUM", requiresApproval: !!c.requiresApproval,
      fulfillmentTeamId: c.fulfillmentTeamId || "",
      estimatedDays: c.estimatedDays != null ? String(c.estimatedDays) : "",
      eligibility: c.eligibility || "", isActive: c.isActive !== false,
    });
    setError("");
    setOpen(true);
  };
  const submit = async (e: any) => {
    e.preventDefault(); setError("");
    const invalid = validateCatalog(form);
    if (invalid) { setError(invalid); return; }
    try {
      const payload = {
        name: form.name.trim(),
        description: form.description || null,
        category: form.category || "General",
        defaultPriority: form.defaultPriority,
        requiresApproval: form.requiresApproval,
        fulfillmentTeamId: form.fulfillmentTeamId || null,
        estimatedDays: form.estimatedDays === "" ? null : Number(form.estimatedDays),
        eligibility: form.eligibility || null,
        isActive: form.isActive,
      };
      if (editing) await patch(`${ENDPOINT}/${editing.id}`, payload);
      else await post(ENDPOINT, payload);
      toast(editing ? "Updated" : "Created");
      setOpen(false);
      qc.invalidateQueries({ queryKey: [ENDPOINT] });
    } catch (err: any) { setError(err.message); }
  };
  const remove = async () => {
    if (!deleteFor) return;
    setDeleting(true);
    try {
      await del(`${ENDPOINT}/${deleteFor.id}`);
      toast("Deleted");
      qc.invalidateQueries({ queryKey: [ENDPOINT] });
      setDeleteFor(null);
    } catch (e: any) { toast(e.message); }
    finally { setDeleting(false); }
  };

  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Service Catalog</h1>
      <div className="flex gap-2">
        <input aria-label="Search records" placeholder="Search…" value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-56" />
        <Button onClick={openCreate}>+ New</Button>
      </div>
    </div>
    <Card className="p-0 overflow-x-auto">
      {q.isLoading ? <Skeleton /> : q.isError ? <div className="p-4">
        <ErrorBox msg={`Could not load Service Catalog: ${(q.error as any)?.message || "request failed"}`} />
        <Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>
      </div> : rows.length === 0 ? <Empty /> :
      <table className="w-full text-sm">
        <caption className="sr-only">Service Catalog list</caption>
        <thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400">
          <th scope="col" className="px-4 py-3">Service</th>
          <th scope="col" className="px-4 py-3">Category</th>
          <th scope="col" className="px-4 py-3">Priority</th>
          <th scope="col" className="px-4 py-3">Approval</th>
          <th scope="col" className="px-4 py-3">Team</th>
          <th scope="col" className="px-4 py-3">Requests</th>
          <th scope="col" className="px-4 py-3">Active</th>
          <th scope="col" className="px-4 py-3">Actions</th>
        </tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id || i} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="px-4 py-3">{r.name}</td>
          <td className="px-4 py-3">{r.category || "—"}</td>
          <td className="px-4 py-3">{r.defaultPriority || "—"}</td>
          <td className="px-4 py-3">{r.requiresApproval ? <Badge>Yes</Badge> : "No"}</td>
          <td className="px-4 py-3">{r.fulfillmentTeam?.name || "—"}</td>
          <td className="px-4 py-3">{r._count?.requests ?? 0}</td>
          <td className="px-4 py-3">{r.isActive === false ? "No" : "Yes"}</td>
          <td className="px-4 py-3 whitespace-nowrap">
            <Button variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => openEdit(r)}>Edit</Button>{" "}
            <Button variant="ghost" aria-label={`Delete ${r.name}`} onClick={() => setDeleteFor(r)}>Delete</Button>
          </td>
        </tr>)}</tbody>
      </table>}
    </Card>
    <div className="mt-3 flex items-center gap-3 text-sm">
      <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
      <span>Page {page} / {totalPages} ({total} records)</span>
      <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
    <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit Service" : "New Service"}>
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox msg={error} />
        <Field label="Name" required>
          <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
        </Field>
        <Field label="Description">
          <textarea rows={3} value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="Category">
          <input value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="e.g. Hardware" />
        </Field>
        <Field label="Default priority">
          <select value={form.defaultPriority} onChange={e => setForm({ ...form, defaultPriority: e.target.value })}>
            {PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={form.requiresApproval}
            onChange={e => setForm({ ...form, requiresApproval: e.target.checked })} /> Requires approval
        </label>
        <Field label="Fulfillment team">
          {teams.isLoading ? <select disabled aria-busy="true"><option>Loading…</option></select> : teams.isError ? <div role="alert" className="text-sm text-red-700">
            Could not load teams. <button type="button" className="underline" onClick={() => teams.refetch()}>Retry</button>
          </div> :
          <select value={form.fulfillmentTeamId} onChange={e => setForm({ ...form, fulfillmentTeamId: e.target.value })}>
            <option value="">No team</option>
            {teamRows.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>}
        </Field>
        <Field label="Estimated days">
          <input type="number" min={0} step={1} value={form.estimatedDays} onChange={e => setForm({ ...form, estimatedDays: e.target.value })} />
        </Field>
        <Field label="Eligibility">
          <input value={form.eligibility} onChange={e => setForm({ ...form, eligibility: e.target.value })} placeholder="Who may request this" />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="h-4 w-4" checked={form.isActive}
            onChange={e => setForm({ ...form, isActive: e.target.checked })} /> Active
        </label>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
    <ConfirmDialog
      open={!!deleteFor}
      title="Delete record?"
      message={`Delete "${deleteFor?.name || "this record"}"? This cannot be undone.`}
      busy={deleting}
      onConfirm={remove}
      onCancel={() => setDeleteFor(null)}
    />
  </div>;
}
