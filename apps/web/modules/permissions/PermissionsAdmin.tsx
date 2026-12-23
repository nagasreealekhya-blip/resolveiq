"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post } from "../../lib/api";
import { Button, Card, Modal, Skeleton, Empty, ErrorBox, useToast, Field } from "../../components/ui";
import type { Permission, PermissionForm } from "./types";

const ENDPOINT = "/permissions";
const EMPTY: PermissionForm = { code: "", description: "", resource: "" };

/** Permission codes are `resource:action`; warn early instead of relying on a later 400. */
export function validatePermission(form: PermissionForm): string {
  if (!form.code.trim()) return "Code is required.";
  if (!/^[^:\s]+:[^:\s]+$/.test(form.code.trim())) return "Code should look like resource:action (no spaces).";
  return "";
}

/**
 * Domain module for permissions: list + create only.
 * The API exposes no update/delete for permission rows (they are seeded reference data),
 * so unlike a generic CRUD page this screen must not offer Edit/Delete actions.
 */
export default function PermissionsAdmin() {
  const qc = useQueryClient(); const toast = useToast();
  const [search, setSearch] = useState(""); const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<PermissionForm>(EMPTY);
  const [error, setError] = useState("");

  const q = useQuery({
    queryKey: [ENDPOINT, search, page],
    queryFn: () => api(`${ENDPOINT}?search=${encodeURIComponent(search)}&page=${page}&limit=20`),
  });
  const raw: any = q.data;
  const rows: Permission[] = Array.isArray(raw) ? raw : (raw?.data || []);
  const total: number = Array.isArray(raw) ? raw.length : (raw?.meta?.total || 0);
  const totalPages: number = raw?.meta?.totalPages || 1;

  const openCreate = () => { setForm(EMPTY); setError(""); setOpen(true); };
  const submit = async (e: any) => {
    e.preventDefault(); setError("");
    const invalid = validatePermission(form);
    if (invalid) { setError(invalid); return; }
    try {
      await post(ENDPOINT, {
        code: form.code.trim(),
        description: form.description || undefined,
        resource: form.resource || undefined,
      });
      toast("Created");
      setOpen(false);
      qc.invalidateQueries({ queryKey: [ENDPOINT] });
    } catch (err: any) { setError(err.message); }
  };

  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Permissions</h1>
      <div className="flex gap-2">
        <input aria-label="Search records" placeholder="Search…" value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-56" />
        <Button onClick={openCreate}>+ New</Button>
      </div>
    </div>
    <Card className="p-0 overflow-x-auto">
      {q.isLoading ? <Skeleton /> : q.isError ? <div className="p-4">
        <ErrorBox msg={`Could not load Permissions: ${(q.error as any)?.message || "request failed"}`} />
        <Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>
      </div> : rows.length === 0 ? <Empty /> :
      <table className="w-full text-sm">
        <caption className="sr-only">Permissions list</caption>
        <thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400">
          <th scope="col" className="px-4 py-3">Code</th>
          <th scope="col" className="px-4 py-3">Description</th>
          <th scope="col" className="px-4 py-3">Resource</th>
        </tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id || i} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="px-4 py-3 font-mono text-xs">{r.code}</td>
          <td className="px-4 py-3">{r.description || "—"}</td>
          <td className="px-4 py-3">{r.resource || "—"}</td>
        </tr>)}</tbody>
      </table>}
    </Card>
    <div className="mt-3 flex items-center gap-3 text-sm">
      <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
      <span>Page {page} / {totalPages} ({total} records)</span>
      <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
    <Modal open={open} onClose={() => setOpen(false)} title="New Permission">
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox msg={error} />
        <Field label="Code (resource:action)" required>
          <input value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} placeholder="e.g. reports:export" required />
        </Field>
        <Field label="Description">
          <input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="Resource">
          <input value={form.resource} onChange={e => setForm({ ...form, resource: e.target.value })} placeholder="e.g. reports" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  </div>;
}
