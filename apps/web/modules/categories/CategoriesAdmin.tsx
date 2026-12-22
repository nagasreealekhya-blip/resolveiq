"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, patch, del } from "../../lib/api";
import { Button, Card, Modal, Skeleton, Empty, ErrorBox, useToast, Field, ConfirmDialog } from "../../components/ui";
import type { Category } from "./types";

const ENDPOINT = "/categories";

/** Domain module for incident categories: list + create/edit dialog + delete confirmation. */
export default function CategoriesAdmin() {
  const qc = useQueryClient(); const toast = useToast();
  const [search, setSearch] = useState(""); const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<Category | null>(null);
  const [form, setForm] = useState<{ name: string; description: string; color: string }>({ name: "", description: "", color: "" });
  const [error, setError] = useState("");
  const [deleteFor, setDeleteFor] = useState<Category | null>(null); const [deleting, setDeleting] = useState(false);

  const q = useQuery({
    queryKey: [ENDPOINT, search, page],
    queryFn: () => api(`${ENDPOINT}?search=${encodeURIComponent(search)}&page=${page}&limit=20`),
  });
  const raw: any = q.data;
  const rows: Category[] = Array.isArray(raw) ? raw : (raw?.data || []);
  const total: number = Array.isArray(raw) ? raw.length : (raw?.meta?.total || 0);
  const totalPages: number = raw?.meta?.totalPages || 1;

  const openCreate = () => { setEditing(null); setForm({ name: "", description: "", color: "" }); setError(""); setOpen(true); };
  const openEdit = (c: Category) => {
    setEditing(c);
    setForm({ name: c.name || "", description: c.description || "", color: c.color || "" });
    setError("");
    setOpen(true);
  };
  const submit = async (e: any) => {
    e.preventDefault(); setError("");
    try {
      const payload = { name: form.name, description: form.description, color: form.color };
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
      <h1 className="text-2xl font-bold">Incident Categories</h1>
      <div className="flex gap-2">
        <input aria-label="Search records" placeholder="Search categories" value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-56" />
        <Button onClick={openCreate}>+ New</Button>
      </div>
    </div>
    <Card className="p-0 overflow-x-auto">
      {q.isLoading ? <Skeleton /> : q.isError ? <div className="p-4">
        <ErrorBox msg={`Could not load Incident Categories: ${(q.error as any)?.message || "request failed"}`} />
        <Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>
      </div> : rows.length === 0 ? <Empty /> :
      <table className="w-full text-sm">
        <caption className="sr-only">Incident Categories list</caption>
        <thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400">
          <th scope="col" className="px-4 py-3">Name</th>
          <th scope="col" className="px-4 py-3">Description</th>
          <th scope="col" className="px-4 py-3">Color</th>
          <th scope="col" className="px-4 py-3">Incidents</th>
          <th scope="col" className="px-4 py-3">Actions</th>
        </tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id || i} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="px-4 py-3">{r.name}</td>
          <td className="px-4 py-3">{r.description || "—"}</td>
          <td className="px-4 py-3">{r.color || "—"}</td>
          <td className="px-4 py-3">{r._count?.incidents ?? 0}</td>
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
    <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit Incident Categories" : "New Incident Categories"}>
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox msg={error} />
        <Field label="Name" required>
          <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
        </Field>
        <Field label="Description">
          <input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="Color">
          <input value={form.color} onChange={e => setForm({ ...form, color: e.target.value })} placeholder="e.g. #4f46e5" />
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
    <ConfirmDialog
      open={!!deleteFor}
      title="Delete record?"
      message={`Delete/deactivate "${deleteFor?.name || "this record"}"? This cannot be undone.`}
      busy={deleting}
      onConfirm={remove}
      onCancel={() => setDeleteFor(null)}
    />
  </div>;
}
