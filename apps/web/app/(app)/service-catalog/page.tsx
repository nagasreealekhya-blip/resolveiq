"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, post } from "../../../lib/api";
import { Badge, Button, Card, ErrorBox, Field, Modal, Spinner, useToast } from "../../../components/ui";

/** Employee-facing service catalog: pick an offering, describe the need, submit a request. */
export default function P(){
  const toast=useToast();
  const q=useQuery({queryKey:["catalog"],queryFn:()=>api<any>("/service-catalog?limit=100")});
  const [pick,setPick]=useState<any>(null);
  const [form,setForm]=useState({title:"",description:""});
  const [err,setErr]=useState(""); const [busy,setBusy]=useState(false);
  if(q.isLoading) return <Spinner/>;
  if(q.error) return <ErrorBox msg={(q.error as any).message}/>;
  const items=q.data?.data||[];
  const open=(it:any)=>{ setPick(it); setForm({title:it.name,description:""}); setErr(""); };
  const submit=async()=>{
    setBusy(true); setErr("");
    try{ await post("/service-requests",{catalogItemId:pick.id,title:form.title,description:form.description||pick.description||pick.name}); toast("Request submitted"); setPick(null); }
    catch(e:any){ setErr(e.message); } finally { setBusy(false); }
  };
  return <div>
    <div className="mb-4 flex items-center justify-between">
      <h1 className="text-2xl font-bold">Service catalog</h1>
      <a className="text-sm text-indigo-600" href="/service-requests">My requests</a>
    </div>
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {items.map((it:any)=><Card key={it.id} className="flex flex-col gap-2">
        <div className="flex items-start justify-between gap-2"><h3 className="font-semibold">{it.name}</h3><Badge value={it.defaultPriority}/></div>
        <p className="flex-1 text-sm text-slate-600 dark:text-slate-400">{it.description||"No description"}</p>
        <div className="text-xs text-slate-600 dark:text-slate-400">{it.category}{it.fulfillmentTeam?` · ${it.fulfillmentTeam.name}`:""}{it.estimatedDays?` · ~${it.estimatedDays} day(s)`:""}{it.requiresApproval?" · approval required":""}</div>
        {it.eligibility&&<div className="text-xs text-slate-600 dark:text-slate-400">Eligibility: {it.eligibility}</div>}
        <Button onClick={()=>open(it)}>Request</Button>
      </Card>)}
      {items.length===0&&<p className="text-sm text-slate-600 dark:text-slate-400">No catalog services available.</p>}
    </div>
    <Modal open={!!pick} onClose={()=>setPick(null)} title={pick?`Request: ${pick.name}`:""}>
      <ErrorBox msg={err}/>
      <div className="space-y-2">
        <Field label="Title"><input value={form.title} onChange={e=>setForm({...form,title:e.target.value})}/></Field>
        <Field label="Details"><textarea rows={4} value={form.description} onChange={e=>setForm({...form,description:e.target.value})} placeholder="What do you need? Include device, software version, dates…"/></Field>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setPick(null)}>Cancel</Button><Button disabled={busy||!form.title.trim()} onClick={submit}>Submit request</Button></div>
      </div>
    </Modal>
  </div>;
}
