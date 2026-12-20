"use client";
import { useState } from "react"; import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, patch, post } from "../../../../lib/api";
import { Button, Card, Modal, Spinner, useToast } from "../../../../components/ui";
export default function Roles(){
  const qc=useQueryClient(); const toast=useToast();
  const [sel,setSel]=useState<any>(null); const [codes,setCodes]=useState<string[]>([]); const [open,setOpen]=useState(false);
  const [name,setName]=useState(""); const [filter,setFilter]=useState("");
  const q=useQuery({queryKey:["roles"],queryFn:()=>api("/roles?limit=100")});
  const perms=useQuery({queryKey:["perms"],queryFn:()=>api("/permissions?limit=100")});
  if(q.isLoading) return <Spinner/>;
  const all:any[]=(perms.data?.data||[]);
  const visible=all.filter((p:any)=>!filter||p.code.includes(filter.trim().toLowerCase()));
  const groups=visible.reduce((m:Record<string,any[]>,p:any)=>{ const g=p.code.split(":")[0]||"other"; (m[g]=m[g]||[]).push(p); return m; },{});
  const toggle=(code:string)=>setCodes(c=>c.includes(code)?c.filter(x=>x!==code):[...c,code]);
  const save=async()=>{ try{ await patch(`/roles/${sel.id}/permissions`,{codes}); toast("Permissions saved"); setOpen(false); qc.invalidateQueries({queryKey:["roles"]}); }catch(e:any){ toast(e.message); } };
  return <div>
    <div className="mb-4 flex justify-between"><h1 className="text-2xl font-bold">Roles</h1></div>
    <div className="mb-4 flex flex-wrap gap-2">
      <input aria-label="New role name" placeholder="New role name (UPPER_CASE)" value={name} onChange={e=>setName(e.target.value)} className="w-64 max-w-full"/>
      <Button disabled={!name.trim()} onClick={async()=>{ try{ await post("/roles",{name:name.trim().toUpperCase()}); toast("Role created"); setName(""); qc.invalidateQueries({queryKey:["roles"]}); }catch(e:any){ toast(e.message); } }}>Create role</Button>
    </div>
    <div className="grid md:grid-cols-2 gap-4">{(q.data?.data||[]).map((r:any)=><Card key={r.id}>
      <div className="flex justify-between"><b>{r.name}</b><span className="text-xs text-slate-600 dark:text-slate-400">{r._count?.userRoles||0} users</span></div>
      <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 break-words">{r.permissions?.map((p:any)=>p.permission.code).join(", ")||"no permissions"}</p>
      <Button variant="secondary" className="mt-2" aria-label={`Edit permissions for ${r.name}`} onClick={()=>{ setSel(r); setCodes((r.permissions||[]).map((p:any)=>p.permission.code)); setFilter(""); setOpen(true); }}>Edit permissions</Button>
    </Card>)}</div>
    <Modal open={open} onClose={()=>setOpen(false)} title={`Permissions — ${sel?.name||""}`}>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <input aria-label="Filter permissions" placeholder="Filter permissions…" value={filter} onChange={e=>setFilter(e.target.value)} className="w-56 max-w-full"/>
        <span className="text-xs text-slate-600 dark:text-slate-400" aria-live="polite">{codes.length} selected</span>
        <Button variant="ghost" onClick={()=>setCodes(all.map((p:any)=>p.code))}>Select all</Button>
        <Button variant="ghost" onClick={()=>setCodes([])}>Clear</Button>
      </div>
      {perms.isLoading?<Spinner/>:<div className="max-h-[55vh] space-y-4 overflow-y-auto pr-1">
        {Object.entries(groups).map(([group,ps]:[string,any])=><fieldset key={group}>
          <legend className="text-sm font-semibold capitalize">{group}</legend>
          <div className="mt-1 grid gap-1 sm:grid-cols-2">
            {(ps as any[]).map((p:any)=><label key={p.code} className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4" checked={codes.includes(p.code)} onChange={()=>toggle(p.code)}/>{p.code}</label>)}
          </div>
        </fieldset>)}
        {!visible.length&&<p className="text-sm text-slate-600 dark:text-slate-400">No permissions match the filter.</p>}
      </div>}
      <div className="mt-3 flex justify-end gap-2"><Button variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button><Button onClick={save} disabled={perms.isLoading}>Save</Button></div>
    </Modal>
  </div>;
}
