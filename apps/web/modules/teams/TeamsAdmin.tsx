"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, patch, del } from "../../lib/api";
import { Button, Card, Modal, Skeleton, Empty, ErrorBox, useToast, Field, ConfirmDialog } from "../../components/ui";
import type { Team, TeamForm } from "./types";

const ENDPOINT = "/teams";
const EMPTY: TeamForm = { name: "", description: "", managerId: "" };
const userName = (u: any) => (u ? `${u.firstName} ${u.lastName}` : "");

/** Team names are required and unique (server-enforced). */
export function validateTeam(form: TeamForm): string {
  if (!form.name.trim()) return "Name is required.";
  return "";
}

/**
 * Domain module for teams: list + create/edit dialog + delete confirmation,
 * plus the membership dialog backed by the team member endpoints.
 */
export default function TeamsAdmin() {
  const qc = useQueryClient(); const toast = useToast();
  const [search, setSearch] = useState(""); const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false); const [editing, setEditing] = useState<Team | null>(null);
  const [form, setForm] = useState<TeamForm>(EMPTY);
  const [error, setError] = useState("");
  const [deleteFor, setDeleteFor] = useState<Team | null>(null); const [deleting, setDeleting] = useState(false);
  const [team, setTeam] = useState<Team | null>(null); const [userId, setUserId] = useState("");

  const q = useQuery({
    queryKey: [ENDPOINT, search, page],
    queryFn: () => api(`${ENDPOINT}?search=${encodeURIComponent(search)}&page=${page}&limit=20`),
  });
  const users = useQuery({ queryKey: ["team-users"], queryFn: () => api("/users?limit=100"), enabled: !!team });
  const userRows: any[] = Array.isArray(users.data) ? users.data : ((users.data as any)?.data || []);
  const raw: any = q.data;
  const rows: Team[] = Array.isArray(raw) ? raw : (raw?.data || []);
  const total: number = Array.isArray(raw) ? raw.length : (raw?.meta?.total || 0);
  const totalPages: number = raw?.meta?.totalPages || 1;

  const members = team?.members || [];
  const candidates = userRows.filter((u: any) => !members.some((m: any) => m.userId === u.id));
  const refresh = () => qc.invalidateQueries({ queryKey: [ENDPOINT] });

  const openCreate = () => { setEditing(null); setForm(EMPTY); setError(""); setOpen(true); };
  const openEdit = (t: Team) => {
    setEditing(t);
    setForm({ name: t.name || "", description: t.description || "", managerId: t.managerId || "" });
    setError("");
    setOpen(true);
  };
  const submit = async (e: any) => {
    e.preventDefault(); setError("");
    const invalid = validateTeam(form);
    if (invalid) { setError(invalid); return; }
    try {
      const payload = { name: form.name.trim(), description: form.description || null, managerId: form.managerId || null };
      if (editing) await patch(`${ENDPOINT}/${editing.id}`, payload);
      else await post(ENDPOINT, payload);
      toast(editing ? "Updated" : "Created");
      setOpen(false);
      refresh();
    } catch (err: any) { setError(err.message); }
  };
  const remove = async () => {
    if (!deleteFor) return;
    setDeleting(true);
    try {
      await del(`${ENDPOINT}/${deleteFor.id}`);
      toast("Deleted");
      refresh();
      setDeleteFor(null);
    } catch (e: any) { toast(e.message); }
    finally { setDeleting(false); }
  };
  const addMember = async () => {
    if (!team || !userId) return;
    try {
      await post(`${ENDPOINT}/${team.id}/members`, { userId });
      const u = candidates.find((x: any) => x.id === userId);
      setTeam({ ...team, members: [...members, { userId, roleInTeam: "AGENT", user: u }] });
      setUserId(""); refresh(); toast("Member added");
    } catch (e: any) { toast(e.message); }
  };
  const removeMember = async (uid: string) => {
    if (!team) return;
    try {
      await del(`${ENDPOINT}/${team.id}/members/${uid}`);
      setTeam({ ...team, members: members.filter((m: any) => m.userId !== uid) });
      refresh(); toast("Member removed");
    } catch (e: any) { toast(e.message); }
  };

  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">Teams</h1>
      <div className="flex gap-2">
        <input aria-label="Search records" placeholder="Search…" value={search}
          onChange={e => { setSearch(e.target.value); setPage(1); }} className="w-56" />
        <Button onClick={openCreate}>+ New</Button>
      </div>
    </div>
    <Card className="p-0 overflow-x-auto">
      {q.isLoading ? <Skeleton /> : q.isError ? <div className="p-4">
        <ErrorBox msg={`Could not load Teams: ${(q.error as any)?.message || "request failed"}`} />
        <Button variant="secondary" onClick={() => q.refetch()}>Retry</Button>
      </div> : rows.length === 0 ? <Empty /> :
      <table className="w-full text-sm">
        <caption className="sr-only">Teams list</caption>
        <thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400">
          <th scope="col" className="px-4 py-3">Name</th>
          <th scope="col" className="px-4 py-3">Description</th>
          <th scope="col" className="px-4 py-3">Manager</th>
          <th scope="col" className="px-4 py-3">Members</th>
          <th scope="col" className="px-4 py-3">Actions</th>
        </tr></thead>
        <tbody>{rows.map((r, i) => <tr key={r.id || i} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
          <td className="px-4 py-3">{r.name}</td>
          <td className="px-4 py-3">{r.description || "—"}</td>
          <td className="px-4 py-3">{r.manager ? userName(r.manager) : "—"}</td>
          <td className="px-4 py-3">{r.members?.length || 0}</td>
          <td className="px-4 py-3 whitespace-nowrap">
            <Button variant="ghost" aria-label={`Members of ${r.name}`} onClick={() => { setTeam(r); setUserId(""); }}>Members</Button>{" "}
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
    <Modal open={open} onClose={() => setOpen(false)} title={editing ? "Edit Team" : "New Team"}>
      <form onSubmit={submit} className="space-y-3">
        <ErrorBox msg={error} />
        <Field label="Name" required>
          <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} required />
        </Field>
        <Field label="Description">
          <input value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        </Field>
        <Field label="Manager">
          <select value={form.managerId} onChange={e => setForm({ ...form, managerId: e.target.value })}>
            <option value="">No manager</option>
            {userRows.map((u: any) => <option key={u.id} value={u.id}>{userName(u)} ({u.email})</option>)}
          </select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
    <Modal open={!!team} onClose={() => setTeam(null)} title={`Members — ${team?.name || ""}`}>
      {members.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">No members yet.</p> :
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {members.map((m: any) => <li key={m.userId} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-words">
              <span className="font-medium">{m.user ? userName(m.user) : m.userId}</span>{" "}
              <span className="text-slate-600 dark:text-slate-400">{m.user?.email || ""} · {m.roleInTeam}</span>
            </span>
            <Button variant="ghost" aria-label={`Remove ${m.user?.email || m.userId} from ${team?.name}`} onClick={() => removeMember(m.userId)}>Remove</Button>
          </li>)}
        </ul>}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="Add member">
          {users.isLoading ? <select disabled aria-busy="true"><option>Loading…</option></select> :
            <select value={userId} onChange={e => setUserId(e.target.value)}>
              <option value="">Select a user…</option>
              {candidates.map((u: any) => <option key={u.id} value={u.id}>{userName(u)} ({u.email})</option>)}
            </select>}
        </Field>
        <Button disabled={!userId} onClick={addMember}>Add</Button>
      </div>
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
