"use client";
import React, { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, patch, del } from "../lib/api";
import { Button, Card, Modal, Skeleton, Empty, ErrorBox, Badge, useToast, Field, ConfirmDialog } from "./ui";

/** Relationship selector: loads candidates from an API collection instead of asking for a UUID.
  If the lookup fails it shows an inline error with a Retry action (no raw-ID fallback). */
function LookupInput({ endpoint, value, onChange, multiple, placeholder, id, "aria-invalid": ariaInvalid, "aria-describedby": describedBy }: any) {
  const q = useQuery({ queryKey: ["lookup", endpoint], queryFn: () => api(`${endpoint}?limit=100`) });
  const rows: any[] = Array.isArray(q.data) ? q.data : (q.data?.data || []);
  const labelOf = (r: any) => {
    if (r.name) return r.name;
    const name = `${r.firstName || ""} ${r.lastName || ""}`.trim();
    const roles = r.userRoles?.map((x: any) => x.role.name).join(",");
    return (name || r.email || r.id) + (roles ? ` (${roles})` : "");
  };
  if (q.isLoading) return <select disabled aria-busy="true"><option>Loading…</option></select>;
  if (q.error) return <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
    <div>Could not load options.</div>
    <button type="button" className="mt-1 font-medium underline disabled:opacity-50" disabled={q.isFetching} onClick={() => q.refetch()}>{q.isFetching ? "Retrying…" : "Retry"}</button>
  </div>;
  if (multiple) return <select id={id} aria-invalid={ariaInvalid} aria-describedby={describedBy} multiple size={6} value={Array.isArray(value) ? value : []} onChange={e => onChange([...e.target.selectedOptions].map(o => o.value))}>
    {rows.map(r => <option key={r.id} value={r.id}>{labelOf(r)}</option>)}
  </select>;
  return <select id={id} aria-invalid={ariaInvalid} aria-describedby={describedBy} value={value || ""} onChange={e => onChange(e.target.value || null)}>
    <option value="">{placeholder || "Select…"}</option>
    {rows.map(r => <option key={r.id} value={r.id}>{labelOf(r)}</option>)}
  </select>;
}

/** Checkbox group whose options come from a lookup endpoint (or static options); value is an array. */
function ChecksInput({ endpoint, options, value, onChange, legend }: any) {
  const q = useQuery({ queryKey: ["checks", endpoint], queryFn: () => api(`${endpoint}?limit=100`), enabled: !!endpoint });
  const rows: any[] = endpoint ? (Array.isArray(q.data) ? q.data : (q.data?.data || [])) : (options || []);
  const opts = rows.map((r: any) => typeof r === "string" ? { value: r, label: r } : { value: r.name ?? r.code ?? r.id, label: r.name ?? r.code ?? r.id });
  const selected: string[] = Array.isArray(value) ? value : [];
  if (endpoint && q.isLoading) return <select disabled aria-busy="true"><option>Loading…</option></select>;
  if (endpoint && q.error) return <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
    <div>Could not load options.</div>
    <button type="button" className="mt-1 font-medium underline disabled:opacity-50" disabled={q.isFetching} onClick={() => q.refetch()}>{q.isFetching ? "Retrying…" : "Retry"}</button>
  </div>;
  return <fieldset>
    <legend className="mb-1 text-sm font-medium">{legend}</legend>
    <div className="grid gap-1 sm:grid-cols-2">
      {opts.map((o: any) => <label key={o.value} className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="h-4 w-4" checked={selected.includes(o.value)}
          onChange={() => onChange(selected.includes(o.value) ? selected.filter(x => x !== o.value) : [...selected, o.value])} />{o.label}
      </label>)}
      {!opts.length && <span className="text-sm text-slate-600 dark:text-slate-400">No options</span>}
    </div>
  </fieldset>;
}

/** Config-driven CRUD page: list table + search + create/edit dialog + delete.
 undefined endpoint fields auto-render as inputs; type:select uses options; type:lookup
 loads relationship candidates from fd.lookup (type:lookup-multi for arrays). */
export function CrudPage({title,endpoint,fields,columns,transform,onCreateExtra,rowActions,headingLevel=1}:any){
  const Heading:any=headingLevel===2?"h2":"h1";
  const qc=useQueryClient(); const toast=useToast();
  const [search,setSearch]=useState(""); const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState<any>(null); const [form,setForm]=useState<any>({});
  const [page,setPage]=useState(1); const [error,setError]=useState("");
  const [deleteFor,setDeleteFor]=useState<any>(null); const [deleting,setDeleting]=useState(false);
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
  const remove=async()=>{ if(!deleteFor)return; setDeleting(true); try{ await del(`${endpoint}/${deleteFor.id}`); toast("Deleted"); qc.invalidateQueries({queryKey:[endpoint]}); setDeleteFor(null); }catch(e:any){toast(e.message)} finally { setDeleting(false); } };
  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
      <Heading className={headingLevel===2?"text-xl font-semibold":"text-2xl font-bold"}>{title}</Heading>
      <div className="flex gap-2"><input aria-label="Search records" placeholder="Search…" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}} className="w-56"/><Button onClick={openCreate}>+ New</Button></div>
    </div>
    <Card className="p-0 overflow-x-auto">
      {q.isLoading?<Skeleton/>:q.isError?<div className="p-4">
        <ErrorBox msg={`Could not load ${title}: ${(q.error as any)?.message || "request failed"}`}/>
        <Button variant="secondary" onClick={()=>q.refetch()}>Retry</Button>
      </div>:rows.length===0?<Empty/>:
      <table className="w-full text-sm"><caption className="sr-only">{title} list</caption><thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400">{columns.map((c:any)=><th key={c.key||c.label} scope="col" className="px-4 py-3">{c.label}</th>)}<th scope="col" className="px-4 py-3">Actions</th></tr></thead>
      <tbody>{rows.map((r:any,i:number)=>{const rowLabel=r.name||r.title||r.email||r.id||`row ${i+1}`;return <tr key={r.id||i} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
        {columns.map((c:any)=><td key={c.key||c.label} className="px-4 py-3">{c.render?c.render(r):(typeof r[c.key]==="boolean"?String(r[c.key]):String(r[c.key]??"—"))}</td>)}
        <td className="px-4 py-3 whitespace-nowrap"><Button variant="ghost" aria-label={`Edit ${rowLabel}`} onClick={()=>openEdit(r)}>Edit</Button> <Button variant="ghost" aria-label={`Delete ${rowLabel}`} onClick={()=>setDeleteFor(r)}>Delete</Button>{rowActions?.(r)}</td>
      </tr>;})}</tbody></table>}
    </Card>
    <div className="mt-3 flex items-center gap-3 text-sm"><Button variant="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Prev</Button><span>Page {page} / {totalPages} ({total} records)</span><Button variant="secondary" disabled={page>=totalPages} onClick={()=>setPage(page+1)}>Next</Button></div>
    <Modal open={open} onClose={()=>setOpen(false)} title={editing?`Edit ${title}`:`New ${title}`}>
      <form onSubmit={submit} className="space-y-3">
        {/* Server/validation errors must be announced inside the dialog, not behind its overlay. */}
        <ErrorBox msg={error}/>
        {fields.map((fd:any)=>fd.type==="checks"
          ?<ChecksInput key={fd.name} legend={fd.label||fd.name} endpoint={fd.checksFrom} options={fd.options} value={form[fd.name]} onChange={(v:any)=>setForm({...form,[fd.name]:v})}/>
          :<Field key={fd.name} label={fd.label||fd.name} required={fd.required}>
          {fd.type==="select"?<select value={form[fd.name]||""} onChange={e=>setForm({...form,[fd.name]:e.target.value})}><option value="">Select…</option>{fd.options.map((o:any)=><option key={o.value||o} value={o.value||o}>{o.label||o}</option>)}</select>
          :fd.type==="lookup"||fd.type==="lookup-multi"?<LookupInput endpoint={fd.lookup} multiple={fd.type==="lookup-multi"} placeholder={fd.placeholder} value={form[fd.name]} onChange={(v:any)=>setForm({...form,[fd.name]:v})}/>
          :fd.type==="textarea"?<textarea rows={3} value={form[fd.name]||""} onChange={e=>setForm({...form,[fd.name]:e.target.value})} required={fd.required}/>
          :fd.type==="checkbox"?<input type="checkbox" checked={!!form[fd.name]} onChange={e=>setForm({...form,[fd.name]:e.target.checked})} className="w-4 h-4"/>
          :<input type={fd.type||"text"} value={form[fd.name]??""} onChange={e=>setForm({...form,[fd.name]:e.target.value})} required={fd.required} placeholder={fd.placeholder||""}/>}
        </Field>)}
        <div className="flex justify-end gap-2 pt-2"><Button variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button><Button type="submit">Save</Button></div>
      </form>
    </Modal>
    <ConfirmDialog
      open={!!deleteFor}
      title="Delete record?"
      message={`Delete/deactivate "${deleteFor?.name || deleteFor?.title || deleteFor?.email || deleteFor?.id || "this record"}"? This cannot be undone.`}
      busy={deleting}
      onConfirm={remove}
      onCancel={()=>setDeleteFor(null)}
    />
  </div>;
}
