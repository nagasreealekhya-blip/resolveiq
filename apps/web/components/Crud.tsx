"use client";
import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, patch, del } from "../lib/api";
import { Button, Card, Modal, Spinner, Empty, ErrorBox, Badge, useToast, Field } from "./ui";

/** Relationship selector: loads candidates from an API collection instead of asking for a UUID.
  Falls back to a plain ID input if the lookup fails, so the form stays usable. */
function LookupInput({ endpoint, value, onChange, multiple, placeholder }: any) {
  const q = useQuery({ queryKey: ["lookup", endpoint], queryFn: () => api(`${endpoint}?limit=100`) });
  const rows: any[] = Array.isArray(q.data) ? q.data : (q.data?.data || []);
  const labelOf = (r: any) => {
    if (r.name) return r.name;
    const name = `${r.firstName || ""} ${r.lastName || ""}`.trim();
    const roles = r.userRoles?.map((x: any) => x.role.name).join(",");
    return (name || r.email || r.id) + (roles ? ` (${roles})` : "");
  };
  if (q.isLoading) return <select disabled><option>Loading…</option></select>;
  if (q.error) return <input value={value || ""} placeholder={placeholder || "ID (lookup unavailable)"} onChange={e => onChange(e.target.value)} />;
  if (multiple) return <select multiple size={6} value={Array.isArray(value) ? value : []} onChange={e => onChange([...e.target.selectedOptions].map(o => o.value))}>
    {rows.map(r => <option key={r.id} value={r.id}>{labelOf(r)}</option>)}
  </select>;
  return <select value={value || ""} onChange={e => onChange(e.target.value || null)}>
    <option value="">{placeholder || "Select…"}</option>
    {rows.map(r => <option key={r.id} value={r.id}>{labelOf(r)}</option>)}
  </select>;
}

/** Config-driven CRUD page: list table + search + create/edit dialog + delete.
 undefined endpoint fields auto-render as inputs; type:select uses options; type:lookup
 loads relationship candidates from fd.lookup (type:lookup-multi for arrays). */
export function CrudPage({title,endpoint,fields,columns,transform,onCreateExtra,rowActions}:any){
  const qc=useQueryClient(); const toast=useToast();
  const [search,setSearch]=useState(""); const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState<any>(null); const [form,setForm]=useState<any>({});
  const [page,setPage]=useState(1); const [error,setError]=useState("");
  const q=useQuery({queryKey:[endpoint,search,page],queryFn:()=>api(`${endpoint}?search=${encodeURIComponent(search)}&page=${page}&limit=20`)});
  const raw=q.data; const rows=Array.isArray(raw)?raw:(raw?.data||[]); const total=Array.isArray(raw)?raw.length:(raw?.meta?.total||0); const totalPages=raw?.meta?.totalPages||1;
  const openCreate=()=>{ setEditing(null); setForm({}); setOpen(true); };
  const openEdit=(r:any)=>{ setEditing(r); const f:any={}; fields.forEach((fd:any)=>{ f[fd.name]= fd.get?fd.get(r):r[fd.name]; }); setForm(f); setOpen(true); };
  const submit=async(e:any)=>{ e.preventDefault(); setError(""); try{
    const payload:any={...form}; fields.forEach((fd:any)=>{ if(fd.type==="number"&&payload[fd.name]!=="") payload[fd.name]=+payload[fd.name]; if(fd.type==="checkbox") payload[fd.name]=!!payload[fd.name]; if(fd.type==="tags"&&typeof payload[fd.name]==="string") payload[fd.name]=payload[fd.name].split(",").map((s:string)=>s.trim()).filter(Boolean); if(fd.omit) delete payload[fd.name]; });
    if(transform) Object.assign(payload, transform(payload,null));
    if(editing) await patch(`${endpoint}/${editing.id}`,payload); else await post(endpoint,payload);
    toast(editing?"Updated":"Created"); setOpen(false); qc.invalidateQueries({queryKey:[endpoint]});
  }catch(err:any){ setError(err.message); } };
  const remove=async(r:any)=>{ if(!confirm("Delete/deactivate this record?"))return; try{ await del(`${endpoint}/${r.id}`); toast("Deleted"); qc.invalidateQueries({queryKey:[endpoint]});}catch(e:any){toast(e.message)} };
  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-bold">{title}</h1>
      <div className="flex gap-2"><input placeholder="Search…" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} className="w-56"/><Button onClick={openCreate}>+ New</Button></div>
    </div>
    <ErrorBox msg={error}/>
    <Card className="p-0 overflow-x-auto">
      {q.isLoading?<Spinner/>:rows.length===0?<Empty/>:
      <table className="w-full text-sm"><thead><tr className="border-b dark:border-slate-800 text-left text-slate-500">{columns.map((c:any)=><th key={c.key||c.label} className="px-4 py-3">{c.label}</th>)}<th className="px-4 py-3">Actions</th></tr></thead>
      <tbody>{rows.map((r:any,i:number)=><tr key={r.id||i} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
        {columns.map((c:any)=><td key={c.key||c.label} className="px-4 py-3">{c.render?c.render(r):(typeof r[c.key]==="boolean"?String(r[c.key]):String(r[c.key]??"—"))}</td>)}
        <td className="px-4 py-3 whitespace-nowrap"><Button variant="ghost" onClick={()=>openEdit(r)}>Edit</Button> <Button variant="ghost" onClick={()=>remove(r)}>Delete</Button>{rowActions?.(r)}</td>
      </tr>)}</tbody></table>}
    </Card>
    <div className="mt-3 flex items-center gap-3 text-sm"><Button variant="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Prev</Button><span>Page {page} / {totalPages} ({total} records)</span><Button variant="secondary" disabled={page>=totalPages} onClick={()=>setPage(page+1)}>Next</Button></div>
    <Modal open={open} onClose={()=>setOpen(false)} title={editing?`Edit ${title}`:`New ${title}`}>
      <form onSubmit={submit} className="space-y-3">
        {fields.map((fd:any)=><Field key={fd.name} label={fd.label||fd.name}>
          {fd.type==="select"?<select value={form[fd.name]||""} onChange={e=>setForm({...form,[fd.name]:e.target.value})}><option value="">Select…</option>{fd.options.map((o:any)=><option key={o.value||o} value={o.value||o}>{o.label||o}</option>)}</select>
          :fd.type==="lookup"||fd.type==="lookup-multi"?<LookupInput endpoint={fd.lookup} multiple={fd.type==="lookup-multi"} placeholder={fd.placeholder} value={form[fd.name]} onChange={(v:any)=>setForm({...form,[fd.name]:v})}/>
          :fd.type==="textarea"?<textarea rows={3} value={form[fd.name]||""} onChange={e=>setForm({...form,[fd.name]:e.target.value})} required={fd.required}/>
          :fd.type==="checkbox"?<input type="checkbox" checked={!!form[fd.name]} onChange={e=>setForm({...form,[fd.name]:e.target.checked})} className="w-4 h-4"/>
          :<input type={fd.type||"text"} value={form[fd.name]??""} onChange={e=>setForm({...form,[fd.name]:e.target.value})} required={fd.required} placeholder={fd.placeholder||""}/>}
        </Field>)}
        <div className="flex justify-end gap-2 pt-2"><Button variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button><Button type="submit">Save</Button></div>
      </form>
    </Modal>
  </div>;
}
