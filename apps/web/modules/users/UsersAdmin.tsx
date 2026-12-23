"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, patch, del } from "../../lib/api";
import { Button, Card, Modal, Skeleton, Empty, ErrorBox, useToast, Field, ConfirmDialog } from "../../components/ui";
import { StepUpModal } from "../../components/StepUp";
import type { User, UserForm } from "./types";

const ENDPOINT = "/users";
const EMPTY: UserForm = { firstName: "", lastName: "", email: "", phone: "", password: "", roles: [] };
const roleNames = (u: User) => (u.userRoles || []).map(r => r.role?.name).filter(Boolean) as string[];

/**
 * Domain validation: users are identified by email, and the API issues no default password,
 * so a password is required when creating and optional (change) when editing.
 */
export function validateUser(form: UserForm, editing: boolean): string {
  if (!form.firstName.trim() || !form.lastName.trim()) return "First and last name are required.";
  if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) return "A valid email is required.";
  if (!editing && form.password.length < 8) return "Password is required for new users (min 8 chars); no default is issued.";
  if (editing && form.password && form.password.length < 8) return "A new password must be at least 8 characters.";
  return "";
}

/** Domain module for user administration, including the step-up-guarded MFA reset action. */
export default function UsersAdmin() {
  const qc = useQueryClient(); const toast = useToast();
  const [search, setSearch] = useState(""); const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<User | null>(null);
  const [form, setForm] = useState<UserForm>(EMPTY);
  const [error, setError] = useState("");
  const [deleteFor, setDeleteFor] = useState<User | null>(null); const [deleting, setDeleting] = useState(false);
  const [resetFor, setResetFor] = useState<User | null>(null);

  const q = useQuery({
    queryKey: [ENDPOINT, search, page],
    queryFn: () => api(`${ENDPOINT}?search=${encodeURIComponent(search)}&page=${page}&limit=20`),
  });
  const roles = useQuery({ queryKey: ["user-roles"], queryFn: () => api("/roles?limit=100") });
  const roleRows: any[] = Array.isArray(roles.data) ? roles.data : ((roles.data as any)?.data || []);
  const raw: any = q.data;
  const rows: User[] = Array.isArray(raw) ? raw : (raw?.data || []);
  const total: number = Array.isArray(raw) ? raw.length : (raw?.meta?.total || 0);
  const totalPages: number = raw?.meta?.totalPages || 1;

  const openCreate = () => { setEditing(null); setForm(EMPTY); setError(""); setOpen(true); };
  const openEdit = (u: User) => {
    setEditing(u);
    setForm({ firstName: u.firstName || "", lastName: u.lastName || "", email: u.email || "", phone: u.phone || "", password: "", roles: roleNames(u) });
    setError("");
    setOpen(true);
  };
  const submit = async (e: any) => {
    e.preventDefault(); setError("");
    const invalid = validateUser(form, !!editing);
    if (invalid) { setError(invalid); return; }
    try {
      const payload: any = {
        firstName: form.firstName.trim(), lastName: form.lastName.trim(), email: form.email.trim(),
        phone: form.phone || null, roles: form.roles,
      };
      if (form.password) payload.password = form.password;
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
  const resetMfa = async (token: string) => {
    if (!resetFor) return;
    try { await api(`${ENDPOINT}/${resetFor.id}/mfa/reset`, { method: "POST", headers: { "x-step-up-token": token } }); toast(`MFA reset for ${resetFor.email}`); }
    catch (e: any) { toast(e.message); }
    finally { setResetFor(null); }
  };
  const toggleRole = (name: string) =>
    setForm(f => ({ ...f, roles: f.roles.includes(name) ? f.roles.filter(r => r !== name) : [...f.roles, name] }));

  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Users</h1>
      <div className="flex gap-2">
        <input aria-label="Search records" placeholder="Search…" value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-56" />
        <Button onClick={openCreate}>+ New</Button>
      </div>
    </div>
    <Card className="p-0 overflow-x-auto">
      {q.isLoading ? <Skeleton /> : q.isError ? <div className="p-4">
        <ErrorBox msg={`Could not load Users: ${(q.error as any)?.message || "request failed"}`} />
        <Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>
      </div> : rows.length === 0 ? <Empty /> :
      <table className="w-full text-sm">
        <caption className="sr-only">Users list</caption>
        <thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400">
          <th scope="col" className="px-4 py-3">Email</th>
          <th scope="col" className="px-4 py-3">Name</th>
          <th scope="col" className="px-4 py-3">Roles</th>
          <th scope="col" className="px-4 py-3">Active</th>
          <th scope="col" className="px-4 py-3">Actions</th>
        </tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id || i} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="px-4 py-3">{r.email}</td>
          <td className="px-4 py-3">{r.firstName} {r.lastName}</td>
          <td className="px-4 py-3">{roleNames(r).join(", ") || "—"}</td>
          <td className="px-4 py-3">{r.isActive === false ? "No" : "Yes"}</td>
          <td className="px-4 py-3 whitespace-nowrap">
            <Button variant="ghost" aria-label={`Edit ${r.email}`} onClick={() => openEdit(r)}>Edit</Button>{" "}
            <Button variant="ghost" aria-label={`Delete ${r.email}`} onClick={() => setDeleteFor(r)}>Delete</Button>{" "}
            <Button variant="ghost" onClick={() => setResetFor(r)}>Reset MFA</Button>
          </td>
        </tr>)}</tbody>
      </table>}
    </Card>
    <div className="mt-3 flex items-center gap-3 text-sm">
      <Button variant="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Prev</Button>
      <span>Page {page} / {totalPages} ({total} records)</span>
      <Button variant="secondary" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>Next</Button>
    </div>
    <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit User" : "New User"}>
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox msg={error} />
        <Field label="First name" required>
          <input value={form.firstName} onChange={e => setForm({ ...form, firstName: e.target.value })} required />
        </Field>
        <Field label="Last name" required>
          <input value={form.lastName} onChange={e => setForm({ ...form, lastName: e.target.value })} required />
        </Field>
        <Field label="Email" required>
          <input type="email" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required />
        </Field>
        <Field label="Phone">
          <input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} />
        </Field>
        <Field label="Password (required for new users)">
          <input type="password" autoComplete="new-password" value={form.password} placeholder="min 8 chars — no default issued"
            onChange={e => setForm({ ...form, password: e.target.value })} />
        </Field>
        <fieldset>
          <legend className="mb-1 text-sm font-medium">Roles</legend>
          <div className="grid gap-1 sm:grid-cols-2">
            {roleRows.map((r: any) => <label key={r.id || r.name} className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-4 w-4" checked={form.roles.includes(r.name)} onChange={() => toggleRole(r.name)} />{r.name}
            </label>)}
            {!roleRows.length && <span className="text-sm text-slate-600 dark:text-slate-400">No roles</span>}
          </div>
        </fieldset>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
    <StepUpModal open={!!resetFor} reason={`Reset MFA for ${resetFor?.email || ""}? Their sessions will be revoked.`}
      onClose={() => setResetFor(null)} onGranted={resetMfa} />
    <ConfirmDialog
      open={!!deleteFor}
      title="Delete record?"
      message={`Delete/deactivate "${deleteFor?.email || "this record"}"? This cannot be undone.`}
      busy={deleting}
      onConfirm={remove}
      onCancel={() => setDeleteFor(null)}
    />
  </div>;
}
