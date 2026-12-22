"use client";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { INCIDENT_STATUSES, PRIORITIES, TRANSITIONS } from "@resolveiq/shared";
import { api, post, patch, API } from "../lib/api";
import { Card, Spinner, ErrorBox, Badge, Button, Field, fmtDate, userName, useToast } from "./ui";

export default function IncidentDetail({id}:any){
  const qc=useQueryClient(); const toast=useToast();
  const [comment,setComment]=useState(""); const [internal,setInternal]=useState(false);
  const [status,setStatus]=useState(""); const [assignee,setAssignee]=useState("");
  const [ai,setAi]=useState<any>(null); const [chatMsg,setChatMsg]=useState(""); const [chat,setChat]=useState<any>(null);
  const [error,setError]=useState("");
  const q=useQuery({queryKey:["incident",id],queryFn:()=>api(`/incidents/${id}`)});
  const me=useQuery({queryKey:["me"],queryFn:()=>api("/auth/me")});
  const isStaff=["AGENT","MANAGER","SUPER_ADMIN"].some(r=>me.data?.roles?.includes(r));
  const agents=useQuery({queryKey:["agents"],queryFn:()=>api("/users?limit=100")});
  const cats=useQuery({queryKey:["cats"],queryFn:()=>api("/categories?limit=100")});
  const related=useQuery({queryKey:["related",id],queryFn:()=>api(`/incidents/related/${id}`)});
  const timeline=useQuery({queryKey:["timeline",id],queryFn:()=>api(`/incidents/${id}/timeline?limit=100`)});
  const refresh=()=>{ qc.invalidateQueries({queryKey:["incident",id]}); qc.invalidateQueries({queryKey:["timeline",id]}); };
  const run=async(fn:any,success="Done")=>{ setError(""); try{ const r=await fn(); toast(success); refresh(); return r; }catch(e:any){ setError(e.message); } };
  if(q.isLoading) return <Spinner/>; if(q.error) return <ErrorBox msg={(q.error as any).message}/>;
  const inc=q.data;
  // Internal notes are staff-only (backend also strips them for non-staff callers).
  const visibleComments=(inc.comments||[]).filter((c:any)=>!c.isInternal||isStaff);
  const upload=async(e:any)=>{ const f=e.target.files?.[0]; if(!f)return; const fd=new FormData(); fd.append("file",f);
    const res=await fetch(`${API}/incidents/${id}/attachments`,{method:"POST",credentials:"include",body:fd});
    if(!res.ok){ const d=await res.json().catch(()=>({})); setError(d.message||"Upload failed"); return; } toast("Uploaded"); refresh(); };
  return <div className="space-y-4">
    <ErrorBox msg={error}/>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h1 className="text-2xl font-bold">{inc.title}</h1><div className="mt-1 flex gap-2"><Badge value={inc.priority}/><Badge value={inc.status}/><span className="text-sm text-slate-600 dark:text-slate-400">{inc.category?.name}</span></div></div>
      <div className="flex gap-2"><Button variant="secondary" onClick={()=>run(()=>post(`/incidents/${id}/escalate`,{}),"Escalated")}>Escalate</Button></div>
    </div>
    <div className="grid lg:grid-cols-3 gap-4">
      <div className="lg:col-span-2 space-y-4">
        <Card><h3 className="font-semibold mb-2">Description</h3><p className="text-sm whitespace-pre-wrap">{inc.description}</p>
          <div className="grid grid-cols-2 gap-2 mt-3 text-sm text-slate-600 dark:text-slate-400">
            <span>Reporter: {userName(inc.reporter)}</span><span>Assignee: {userName(inc.assignee)}</span>
            <span>Created: {fmtDate(inc.createdAt)}</span><span>Response due: {fmtDate(inc.responseDueAt)}</span>
            <span>Resolution due: {fmtDate(inc.resolutionDueAt)}</span><span>Resolved: {fmtDate(inc.resolvedAt)}</span>
            <span>Urgency: {inc.urgency}</span><span>Impact: {inc.impact}</span>{inc.problem&&<span>Problem: {inc.problem.title}</span>}
          </div></Card>
        <Card><h3 className="font-semibold mb-3">Update status / assign</h3>
          <div className="flex flex-wrap gap-2 items-end">
            <Field label="New status"><select value={status} onChange={e=>setStatus(e.target.value)} className="w-44"><option value="">Select…</option>{INCIDENT_STATUSES.map(s=><option key={s} disabled={s!==inc.status&&!(TRANSITIONS[inc.status]||[]).includes(s)}>{s}</option>)}</select></Field>
            <Button onClick={()=>status&&run(()=>patch(`/incidents/${id}/status`,{status}),"Status updated")}>Apply status</Button>
            <Field label="Assign to"><select value={assignee} onChange={e=>setAssignee(e.target.value)} className="w-52"><option value="">Select user…</option>{(agents.data?.data||agents.data||[]).map((u:any)=><option key={u.id} value={u.id}>{userName(u)} ({u.email})</option>)}</select></Field>
            <Button onClick={()=>assignee&&run(()=>patch(`/incidents/${id}/assign`,{assigneeId:assignee}),"Assigned")}>Assign</Button>
          </div>
          <Field label="Priority / Category"><div className="flex gap-2">
            <select defaultValue={inc.priority} id="prio" aria-label="Priority" className="w-40">{PRIORITIES.map(p=><option key={p}>{p}</option>)}</select>
            <select defaultValue={inc.categoryId||""} id="cat" aria-label="Category" className="w-48"><option value="">No category</option>{(cats.data?.data||[]).map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</select>
            <Button variant="secondary" onClick={()=>run(()=>patch(`/incidents/${id}`,{priority:(document.getElementById("prio") as any).value,categoryId:(document.getElementById("cat") as any).value||null}),"Updated")}>Save</Button>
          </div></Field>
        </Card>
        <Card><h3 className="font-semibold mb-2">Attachments</h3>
          <input type="file" aria-label="Attach a file" onChange={upload} className="mb-2"/>
          {(inc.attachments||[]).map((a:any)=><div key={a.id} className="text-sm py-1 flex justify-between"><span>{a.fileName} ({Math.round(a.sizeBytes/1024)} KB)</span><a className="text-indigo-600" href={`${API}/incidents/${id}/attachments/${a.id}/download`}>Download</a></div>)}
          {!(inc.attachments||[]).length&&<p className="text-sm text-slate-600 dark:text-slate-400">None</p>}
        </Card>
        <Card><h3 className="font-semibold mb-2">🤖 AI Assistant (AI-generated suggestions)</h3>
          <div className="flex flex-wrap gap-2 mb-3">
            <Button variant="secondary" onClick={async()=>setAi(await run(()=>post("/ai/classify",{text:inc.title+" "+inc.description,incidentId:id}),"Classified"))}>Classify</Button>
            <Button variant="secondary" onClick={async()=>setAi(await run(()=>post("/ai/recommendations",{text:inc.title+" "+inc.description,incidentId:id}),"Recommendations ready"))}>Troubleshooting steps</Button>
            <Button variant="secondary" onClick={async()=>setAi(await run(()=>post("/ai/summarize",{incidentId:id}),"Summarized"))}>Summarize</Button>
            <Button variant="secondary" onClick={async()=>setAi({similar:(await run(()=>api(`/ai/similar?text=${encodeURIComponent(inc.title+" "+inc.description)}&incidentId=${id}`),"Similar loaded")).data})}>Similar incidents</Button>
            <Button variant="secondary" onClick={async()=>setAi(await run(()=>post("/ai/route",{text:inc.description}),"Routing suggestion"))}>Suggest routing</Button>
          </div>
          {ai&&<div className="text-sm bg-indigo-50 dark:bg-indigo-950 rounded p-3 whitespace-pre-wrap">{JSON.stringify(ai,null,2)?.slice(0,3000)}{(ai.predictionId||ai.id)&&<div className="mt-2 flex gap-2"><Button onClick={()=>run(()=>patch(`/ai/predictions/${ai.id}/feedback`,{accept:true}),"Accepted")}>Accept prediction</Button><Button variant="secondary" onClick={()=>run(()=>patch(`/ai/predictions/${ai.id}/feedback`,{accept:false}),"Rejected")}>Reject</Button></div>}</div>}
          <div className="flex gap-2 mt-3"><input placeholder="Ask AI assistant…" value={chatMsg} onChange={e=>setChatMsg(e.target.value)}/><Button onClick={async()=>setChat(await post("/ai/chat",{message:chatMsg,incidentId:id}))}>Ask</Button></div>
          {chat&&<div className="mt-2 text-sm bg-slate-50 dark:bg-slate-800 rounded p-3 whitespace-pre-wrap">{chat.reply}</div>}
        </Card>
        <Card><h3 className="font-semibold mb-2">Comments & internal notes</h3>
          {visibleComments.map((c:any)=><div key={c.id} className={`py-2 border-b dark:border-slate-800 ${c.isInternal?"text-amber-700 dark:text-amber-300":""}`}><div className="text-xs text-slate-600 dark:text-slate-400">{userName(c.author)} · {fmtDate(c.createdAt)}{c.isInternal?" · internal note":""}</div><p className="text-sm">{c.body}</p></div>)}
          {!(inc.comments||[]).length&&<p className="text-sm text-slate-600 dark:text-slate-400">No comments yet</p>}
          <div className="mt-3 space-y-2"><textarea rows={3} placeholder="Write a comment…" value={comment} onChange={e=>setComment(e.target.value)}/>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="w-4" checked={internal} onChange={e=>setInternal(e.target.checked)}/> Internal note (agents/managers)</label>
          <Button onClick={()=>comment&&run(async()=>{ const r=await post(`/incidents/${id}/comments`,{body:comment,isInternal:internal}); setComment(""); return r; },"Comment added")}>Add comment</Button></div>
        </Card>
      </div>
      <div className="space-y-4">
        <Card><h3 className="font-semibold mb-2">Timeline</h3>
          {timeline.isLoading&&<p className="text-sm text-slate-600 dark:text-slate-400">Loading…</p>}
          {timeline.error&&<p className="text-sm text-red-600">Timeline unavailable</p>}
          {(timeline.data?.events||[]).map((e:any,i:number)=><div key={i} className="text-sm py-1 border-b dark:border-slate-800 last:border-0">
            <div className="flex items-center justify-between gap-2"><span className="font-medium">{e.type}</span><span className="text-xs text-slate-500">{fmtDate(e.at)}</span></div>
            <div className="text-slate-600 dark:text-slate-400">{e.summary}</div>
            {e.actor&&<div className="text-xs text-slate-500">{e.actor}</div>}
          </div>)}
          {timeline.data && !(timeline.data.events||[]).length && <p className="text-sm text-slate-600 dark:text-slate-400">No events</p>}
          {timeline.data?.links && Object.keys(timeline.data.links).length>0 && <div className="mt-3 pt-3 border-t dark:border-slate-800">
            <div className="text-xs font-semibold uppercase text-slate-500 mb-1">Linked records</div>
            {Object.entries(timeline.data.links).map(([k,v]:any)=><div key={k} className="text-sm flex items-center gap-2"><span className="capitalize text-slate-600 dark:text-slate-400">{k}:</span> {v.title||v.name} <Badge value={v.status}/></div>)}
          </div>}
        </Card>
        <Card><h3 className="font-semibold mb-2">AI predictions</h3>
          {(inc.aiPredictions||[]).map((p:any)=><div key={p.id} className="text-sm border-b dark:border-slate-800 py-2"><div className="flex justify-between"><span>{p.type} · {p.status}</span><span className="text-slate-500">{fmtDate(p.createdAt)}</span></div><div className="text-xs text-slate-600 dark:text-slate-400">{p.provider} · confidence {p.confidence??"—"}</div></div>)}
        </Card>
        <Card><h3 className="font-semibold mb-2">Related incidents</h3>
          {(related.data?.data||[]).map((r:any)=><div key={r.id} className="text-sm py-1"><a className="text-indigo-600" href={`/incidents/${r.id}`}>{r.title}</a> <Badge value={r.status}/></div>)}
        </Card>
      </div>
    </div>
  </div>;
}
