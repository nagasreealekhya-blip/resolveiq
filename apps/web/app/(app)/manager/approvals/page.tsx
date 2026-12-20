"use client";
import { useState } from "react"; import { useQuery, useQueryClient } from "@tanstack/react-query"; import { api, post } from "../../../../lib/api";
import { Button, Card, Spinner, Badge, useToast, fmtDate } from "../../../../components/ui";
export default function Approvals(){
  const qc=useQueryClient(); const toast=useToast();
  const srs=useQuery({queryKey:["ap-sr"],queryFn:()=>api("/service-requests?status=PENDING_APPROVAL&limit=50")});
  const chs=useQuery({queryKey:["ap-ch"],queryFn:()=>api("/changes?status=PENDING_APPROVAL&limit=50")});
  const [busy,setBusy]=useState("");
  const act=async(kind:string,id:string,action:string)=>{ if(busy) return; setBusy(kind+id+action); try{ await post(`/${kind}/${id}/approve`,{action}); toast("Done"); qc.invalidateQueries(); }catch(e:any){toast(e.message)} finally{ setBusy(""); } };
  if(srs.isLoading||chs.isLoading) return <Spinner/>;
  return <div className="space-y-6"><h1 className="text-2xl font-bold">Approvals</h1>
  <Card><h3 className="font-semibold mb-2">Service requests pending approval</h3>{(srs.data?.data||[]).map((r:any)=><div key={r.id} className="flex justify-between border-b dark:border-slate-800 py-2 text-sm"><span><b>{r.title}</b> · {r.category} · {fmtDate(r.createdAt)}</span><span><Button variant="ghost" disabled={!!busy} onClick={()=>act("service-requests",r.id,"approve")}>Approve</Button><Button variant="ghost" disabled={!!busy} onClick={()=>act("service-requests",r.id,"reject")}>Reject</Button></span></div>)}{!(srs.data?.data||[]).length&&<p className="text-sm text-slate-600 dark:text-slate-400">None pending</p>}</Card>
  <Card><h3 className="font-semibold mb-2">Change requests pending approval</h3>{(chs.data?.data||[]).map((r:any)=><div key={r.id} className="flex justify-between border-b dark:border-slate-800 py-2 text-sm"><span><b>{r.title}</b> · <Badge value={r.risk}/></span><span><Button variant="ghost" disabled={!!busy} onClick={()=>act("changes",r.id,"approve")}>Approve</Button><Button variant="ghost" disabled={!!busy} onClick={()=>act("changes",r.id,"reject")}>Reject</Button></span></div>)}{!(chs.data?.data||[]).length&&<p className="text-sm text-slate-600 dark:text-slate-400">None pending</p>}</Card>
  </div>;
}
