"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CrudPage } from "../../../../components/Crud";
import { Button, Modal, Field, useToast } from "../../../../components/ui";
import { api, post, del } from "../../../../lib/api";

/** Teams admin: generic CRUD for the team record plus a bespoke membership dialog
  (the API exposes add/remove member endpoints that the form did not surface). */
export default function P() {
  const qc = useQueryClient(); const toast = useToast();
  const [team, setTeam] = useState<any>(null); const [userId, setUserId] = useState("");
  const users = useQuery({ queryKey: ["team-users"], queryFn: () => api("/users?limit=100"), enabled: !!team });
  const members: any[] = team?.members || [];
  const candidates = (users.data?.data || []).filter((u: any) => !members.some((m: any) => m.userId === u.id));
  const refresh = () => qc.invalidateQueries({ queryKey: ["/teams"] });
  const add = async () => {
    if (!team || !userId) return;
    try {
      await post(`/teams/${team.id}/members`, { userId });
      const u = candidates.find((x: any) => x.id === userId);
      setTeam({ ...team, members: [...members, { userId, roleInTeam: "AGENT", user: u }] });
      setUserId(""); refresh(); toast("Member added");
    } catch (e: any) { toast(e.message); }
  };
  const remove = async (uid: string) => {
    try {
      await del(`/teams/${team.id}/members/${uid}`);
      setTeam({ ...team, members: members.filter((m: any) => m.userId !== uid) });
      refresh(); toast("Member removed");
    } catch (e: any) { toast(e.message); }
  };
  return <>
    <CrudPage title="Teams" endpoint="/teams"
      fields={[{ name: "name", label: "Name", required: true }, { name: "description", label: "Description" }, { name: "managerId", label: "Manager", type: "lookup", lookup: "/users", placeholder: "No manager" }]}
      columns={[{ key: "name", label: "Name" }, { key: "description", label: "Description" }, { key: "manager", label: "Manager", render: (r: any) => r.manager ? `${r.manager.firstName} ${r.manager.lastName}` : "—" }, { key: "members", label: "Members", render: (r: any) => r.members?.length || 0 }]}
      rowActions={(r: any) => <Button variant="ghost" aria-label={`Members of ${r.name}`} onClick={() => { setTeam(r); setUserId(""); }}>Members</Button>} />
    <Modal open={!!team} onClose={() => setTeam(null)} title={`Members — ${team?.name || ""}`}>
      {members.length === 0 ? <p className="text-sm text-slate-600 dark:text-slate-400">No members yet.</p> :
        <ul className="divide-y divide-slate-200 dark:divide-slate-800">
          {members.map((m: any) => <li key={m.userId} className="flex items-center justify-between gap-2 py-2 text-sm">
            <span className="min-w-0 break-words"><span className="font-medium">{m.user ? `${m.user.firstName} ${m.user.lastName}` : m.userId}</span> <span className="text-slate-600 dark:text-slate-400">{m.user?.email || ""} · {m.roleInTeam}</span></span>
            <Button variant="ghost" aria-label={`Remove ${m.user?.email || m.userId} from ${team?.name}`} onClick={() => remove(m.userId)}>Remove</Button>
          </li>)}
        </ul>}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="Add member">
          {users.isLoading ? <select disabled aria-busy="true"><option>Loading…</option></select> :
            <select value={userId} onChange={e => setUserId(e.target.value)}>
              <option value="">Select a user…</option>
              {candidates.map((u: any) => <option key={u.id} value={u.id}>{u.firstName} {u.lastName} ({u.email})</option>)}
            </select>}
        </Field>
        <Button disabled={!userId} onClick={add}>Add</Button>
      </div>
    </Modal>
  </>;
}
