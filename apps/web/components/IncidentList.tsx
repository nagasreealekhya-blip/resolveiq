"use client";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";
import { Card, Skeleton, Empty, ErrorBox, Badge, Button, fmtDate, userName } from "./ui";
export default function IncidentList({mine=false,title="Incidents"}:any){
  const params=useSearchParams();
  const [search,setSearch]=useState(params.get("search")||""); const [status,setStatus]=useState(""); const [priority,setPriority]=useState("");
  const [page,setPage]=useState(1); const [sort,setSort]=useState("-createdAt");
  const qs=new URLSearchParams({page:String(page),limit:"20",sort}); if(search)qs.set("search",search); if(status)qs.set("status",status); if(priority)qs.set("priority",priority); if(mine)qs.set("mine","true");
  const q=useQuery({queryKey:["incidents",qs.toString(),mine],queryFn:()=>api("/incidents?"+qs.toString())});
  const rows=q.data?.data||[]; const meta=q.data?.meta||{};
  return <div>
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3"><h1 className="text-2xl font-bold">{title}</h1><Link href="/incidents/new"><Button>+ New Incident</Button></Link></div>
    <div className="mb-4 flex flex-wrap gap-2">
      <input placeholder="Search title/description…" className="w-64" value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}/>
      <select aria-label="Status filter" value={status} onChange={e=>setStatus(e.target.value)} className="w-44"><option value="">All statuses</option>{["OPEN","ASSIGNED","IN_PROGRESS","PENDING","RESOLVED","CLOSED","REOPENED"].map(s=><option key={s}>{s}</option>)}</select>
      <select aria-label="Priority filter" value={priority} onChange={e=>setPriority(e.target.value)} className="w-40"><option value="">All priorities</option>{["CRITICAL","HIGH","MEDIUM","LOW"].map(s=><option key={s}>{s}</option>)}</select>
      <select aria-label="Sort order" value={sort} onChange={e=>setSort(e.target.value)} className="w-44"><option value="-createdAt">Newest</option><option value="createdAt">Oldest</option><option value="-priority">Priority</option></select>
    </div>
    {q.isLoading?<Card className="p-0"><Skeleton rows={8}/></Card>:q.error?<ErrorBox msg={(q.error as any).message}/>:rows.length===0?<Card><Empty msg="No incidents match. Create one!"/></Card>:
    <Card className="p-0 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400"><th className="px-4 py-3">Title</th><th>Priority</th><th>Status</th><th>Category</th><th>Reporter</th><th>Assignee</th><th>Due</th><th>Created</th></tr></thead>
    <tbody>{rows.map((r:any)=><tr key={r.id} className="border-b dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
      <td className="px-4 py-3"><Link className="text-indigo-600 font-medium" href={`/incidents/${r.id}`}>{r.title}</Link></td>
      <td><Badge value={r.priority}/></td><td><Badge value={r.status}/></td><td>{r.category?.name||"—"}</td><td>{userName(r.reporter)}</td><td>{userName(r.assignee)}</td><td>{fmtDate(r.resolutionDueAt)}</td><td>{fmtDate(r.createdAt)}</td>
    </tr>)}</tbody></table></Card>}
    <div className="mt-3 flex gap-3 items-center text-sm"><Button variant="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Prev</Button><span>Page {page}/{meta.totalPages||1} ({meta.total||0})</span><Button variant="secondary" disabled={page>=(meta.totalPages||1)} onClick={()=>setPage(page+1)}>Next</Button></div>
  </div>;
}
