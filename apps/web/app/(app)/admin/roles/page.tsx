"use client";
import { useState } from "react"; import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, patch, post } from "../../../../lib/api";
import { Button, Card, Modal, Spinner, Field, useToast } from "../../../../components/ui";
export default function Roles(){
  const qc=useQueryClient(); const toast=useToast(); const [sel,setSel]=useState<any>(null); const [codes,setCodes]=useState(""); const [open,setOpen]=useState(false); const [name,setName]=useState("");
  const q=useQuery({queryKey:["roles"],queryFn:()=>api("/roles?limit=100")});
  const perms=useQuery({queryKey:["perms"],queryFn:()=>api("/permissions?limit=100")});
  if(q.isLoading) return <Spinner/>;
  return <div><div className="mb-4 flex justify-between"><h1 className="text-2xl font-bold">Roles</h1></div>
  <div className="mb-4 flex gap-2"><input placeholder="New role name (UPPER_CASE)" value={name} onChange={e=>setName(e.target.value)} className="w-64"/><Button onClick={async()=>{ await post("/roles",{name:name.toUpperCase()}); toast("Role created"); qc.invalidateQueries({queryKey:["roles"]}); }}>Create role</Button></div>
  <div className="grid md:grid-cols-2 gap-4">{(q.data?.data||[]).map((r:any)=><Card key={r.id}><div className="flex justify-between"><b>{r.name}</b><span className="text-xs text-slate-500">{r._count?.userRoles||0} users</span></div>
    <p className="text-xs text-slate-500 mt-1">{r.permissions?.map((p:any)=>p.permission.code).join(", ")||"no permissions"}</p>
    <Button variant="secondary" className="mt-2" onClick={()=>{setSel(r); setCodes((r.permissions||[]).map((p:any)=>p.permission.code).join(",")); setOpen(true);}}>Edit permissions</Button></Card>)}</div>
  <Modal open={open} onClose={()=>setOpen(false)} title={`Permissions — ${sel?.name||""}`}>
    <Field label={`All codes: ${(perms.data?.data||[]).map((p:any)=>p.code).join(", ")}`}><textarea rows={4} value={codes} onChange={e=>setCodes(e.target.value)} placeholder="comma separated permission codes"/></Field>
    <div className="mt-3 flex justify-end gap-2"><Button variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button><Button onClick={async()=>{ await patch(`/roles/${sel.id}/permissions`,{codes:codes.split(",").map((s:string)=>s.trim()).filter(Boolean)}); toast("Saved"); setOpen(false); qc.invalidateQueries({queryKey:["roles"]}); }}>Save</Button></div>
  </Modal></div>;
}
