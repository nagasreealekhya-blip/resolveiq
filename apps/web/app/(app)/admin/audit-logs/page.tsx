"use client";
import { useState } from "react"; import { useQuery } from "@tanstack/react-query"; import { api } from "../../../../lib/api";
import { Button, Card, Spinner, fmtDate } from "../../../../components/ui";
export default function Audit(){
  const [action,setAction]=useState(""); const [page,setPage]=useState(1);
  const q=useQuery({queryKey:["audit",action,page],queryFn:()=>api(`/audit-logs?action=${encodeURIComponent(action)}&page=${page}&limit=30`)});
  return <div><div className="mb-4 flex gap-2 items-center"><h1 className="text-2xl font-bold">Audit Logs</h1><input placeholder="Filter action…" className="w-56" value={action} onChange={e=>setAction(e.target.value)}/></div>
  {q.isLoading?<Spinner/>:<Card className="p-0 overflow-x-auto" role="region" aria-label="Audit log table" tabIndex={0}><table className="w-full text-sm"><caption className="sr-only">Audit log entries</caption><thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400"><th scope="col" className="px-4 py-3">Time</th><th scope="col">Actor</th><th scope="col">Action</th><th scope="col">Resource</th><th scope="col">Resource ID</th><th scope="col">Details</th></tr></thead>
  <tbody>{(q.data?.data||[]).map((a:any)=><tr key={a.id} className="border-b dark:border-slate-800"><td className="px-4 py-2">{fmtDate(a.createdAt)}</td><td>{a.actor?`${a.actor.firstName} ${a.actor.lastName}`:"System"}</td><td>{a.action}</td><td>{a.resource}</td><td className="text-xs">{a.resourceId||"—"}</td><td className="text-xs">{a.metadata?JSON.stringify(a.metadata):""}</td></tr>)}</tbody></table></Card>}
  <div className="mt-3 flex gap-2 text-sm"><Button variant="secondary" disabled={page<=1} onClick={()=>setPage(page-1)}>Prev</Button><span>Page {page}/{q.data?.meta?.totalPages||1}</span><Button variant="secondary" disabled={page>=(q.data?.meta?.totalPages||1)} onClick={()=>setPage(page+1)}>Next</Button></div></div>;
}
