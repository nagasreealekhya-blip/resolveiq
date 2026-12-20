"use client";
import { useState } from "react"; import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, post, patch } from "../../../lib/api";
import { Button, Card, Modal, Spinner, Empty, ErrorBox, Badge, Field, useToast } from "../../../components/ui";
export default function KB(){
  const qc=useQueryClient(); const toast=useToast();
  const [search,setSearch]=useState(""); const [cat,setCat]=useState(""); const [open,setOpen]=useState(false);
  const [editing,setEditing]=useState<any>(null); const [f,setF]=useState<any>({}); const [err,setErr]=useState(""); const [page,setPage]=useState(1);
  const cats=useQuery({queryKey:["kbcats"],queryFn:()=>api("/knowledge-base/categories?limit=100")});
  const q=useQuery({queryKey:["kb",search,cat,page],queryFn:()=>api(`/knowledge-base?search=${encodeURIComponent(search)}&categoryId=${cat}&page=${page}&limit=20&includeDrafts=true`)});
  const rows=q.data?.data||[];
  const save=async(e:any)=>{ e.preventDefault(); try{ editing?await patch(`/knowledge-base/${editing.id}`,f):await post("/knowledge-base",f); toast("Saved"); setOpen(false); qc.invalidateQueries({queryKey:["kb"]}); }catch(x:any){setErr(x.message)} };
  const fb=async(a:any,helpful:boolean)=>{ await post(`/knowledge-base/${a.id}/feedback`,{helpful}); toast(helpful?"Marked helpful":"Marked unhelpful"); qc.invalidateQueries({queryKey:["kb"]}); };
  return <div>
    <div className="mb-4 flex flex-wrap justify-between gap-3"><h1 className="text-2xl font-bold">Knowledge Base</h1>
    <div className="flex flex-wrap gap-2"><input placeholder="Search articles…" aria-label="Search articles" className="w-56 max-w-full" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Category filter" value={cat} onChange={e=>setCat(e.target.value)} className="w-44 max-w-full"><option value="">All categories</option>{(cats.data?.data||[]).map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
    <Button onClick={()=>{setEditing(null);setF({});setOpen(true)}}>+ Article</Button></div></div>
    <ErrorBox msg={err}/>
    {q.isLoading?<Spinner/>:rows.length===0?<Card><Empty msg="No articles. Create the first one!"/></Card>:
    <div className="grid md:grid-cols-2 gap-4">{rows.map((a:any)=><Card key={a.id}>
      <div className="flex justify-between gap-2"><h3 className="min-w-0 break-words font-semibold">{a.title}</h3><Badge value={a.status}/></div>
      <p className="text-sm text-slate-600 dark:text-slate-400 mt-1 line-clamp-3 break-words">{a.summary||a.body}</p>
      <div className="mt-2 flex flex-wrap gap-1">{(a.tags||[]).map((t:string)=><span key={t} className="rounded bg-slate-100 dark:bg-slate-800 px-2 py-0.5 text-xs">{t}</span>)}</div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-400"><span className="min-w-0 break-words">{a.category?.name||""} · {a.views} views · 👍{a.helpfulCount} 👎{a.unhelpfulCount}</span>
      <span className="flex flex-wrap gap-1"><Button variant="ghost" onClick={()=>fb(a,true)}>👍 Helpful</Button><Button variant="ghost" onClick={()=>fb(a,false)}>👎</Button><Button variant="ghost" onClick={()=>{setEditing(a);setF(a);setOpen(true)}}>Edit</Button></span></div>
      <details className="mt-2"><summary className="cursor-pointer text-sm text-indigo-600">Read article</summary><p className="mt-2 text-sm whitespace-pre-wrap break-words">{a.body}</p></details>
    </Card>)}</div>}
    <div className="mt-3 flex gap-2 text-sm"><Button variant="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Prev</Button><span>Page {page}</span><Button variant="secondary" disabled={rows.length<20} onClick={()=>setPage(page+1)}>Next</Button></div>
    <Modal open={open} onClose={()=>setOpen(false)} title={editing?"Edit article":"New article"}>
      <form onSubmit={save} className="space-y-3">
        <Field label="Title"><input required value={f.title||""} onChange={e=>setF({...f,title:e.target.value})}/></Field>
        <Field label="Summary"><input value={f.summary||""} onChange={e=>setF({...f,summary:e.target.value})}/></Field>
        <Field label="Body"><textarea rows={6} required value={f.body||""} onChange={e=>setF({...f,body:e.target.value})}/></Field>
        <Field label="Category"><select value={f.categoryId||""} onChange={e=>setF({...f,categoryId:e.target.value||null})}><option value="">None</option>{(cats.data?.data||[]).map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Status"><select value={f.status||"DRAFT"} onChange={e=>setF({...f,status:e.target.value})}>{["DRAFT","PUBLISHED","ARCHIVED"].map(s=><option key={s}>{s}</option>)}</select></Field>
        <Field label="Tags (comma separated)"><input value={Array.isArray(f.tags)?f.tags.join(","):(f.tags||"")} onChange={e=>setF({...f,tags:e.target.value.split(",").map((s:string)=>s.trim()).filter(Boolean)})}/></Field>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button><Button type="submit" disabled={!f.title}>Save</Button></div>
      </form></Modal>
  </div>;
}
