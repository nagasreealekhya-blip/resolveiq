"use client";
import { useState } from "react"; import { useQuery } from "@tanstack/react-query"; import { useRouter } from "next/navigation";
import { PRIORITIES } from "@resolveiq/shared";
import { api, post } from "../../../../lib/api"; import { Button, Card, ErrorBox, Field, useToast } from "../../../../components/ui";
export default function NewIncident(){
  const router=useRouter(); const toast=useToast(); const [f,setF]=useState<any>({priority:"MEDIUM"}); const [err,setErr]=useState(""); const [ai,setAi]=useState<any>(null);
  const cats=useQuery({queryKey:["cats"],queryFn:()=>api("/categories?limit=100")}); const users=useQuery({queryKey:["users"],queryFn:()=>api("/users?limit=100")});
  const teams=useQuery({queryKey:["teams"],queryFn:()=>api("/teams?limit=100")});
  const suggest=async()=>{ try{ setAi(await post("/ai/classify",{text:(f.title||"")+" "+(f.description||"")})); }catch(e:any){setErr(e.message)} };
  const submit=async(e:any)=>{ e.preventDefault(); try{ const inc=await post("/incidents",f); toast("Incident created"); router.push(`/incidents/${inc.id}`); }catch(x:any){setErr(x.message)} };
  return <div className="max-w-3xl"><h1 className="text-2xl font-bold mb-4">New Incident</h1><ErrorBox msg={err}/>
  <Card><form onSubmit={submit} className="space-y-3">
    <Field label="Title"><input required value={f.title||""} onChange={e=>setF({...f,title:e.target.value})}/></Field>
    <Field label="Description"><textarea rows={4} required value={f.description||""} onChange={e=>setF({...f,description:e.target.value})}/></Field>
    <div className="grid grid-cols-2 gap-3">
      <Field label="Category"><select value={f.categoryId||""} onChange={e=>setF({...f,categoryId:e.target.value||null})}><option value="">Select…</option>{(cats.data?.data||[]).map((c:any)=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      <Field label="Priority"><select value={f.priority} onChange={e=>setF({...f,priority:e.target.value})}>{PRIORITIES.map(p=><option key={p}>{p}</option>)}</select></Field>
      <Field label="Assign to (optional)"><select value={f.assigneeId||""} onChange={e=>setF({...f,assigneeId:e.target.value||null})}><option value="">Unassigned</option>{(users.data?.data||[]).map((u:any)=><option key={u.id} value={u.id}>{u.firstName} {u.lastName} — {u.userRoles?.map((r:any)=>r.role.name).join(",")}</option>)}</select></Field>
      <Field label="Team (optional)"><select value={f.teamId||""} onChange={e=>setF({...f,teamId:e.target.value||null})}><option value="">None</option>{(teams.data?.data||[]).map((t:any)=><option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
    </div>
    <div className="flex gap-2"><Button type="submit">Create incident</Button><Button variant="secondary" onClick={suggest}>🤖 AI classify suggestion</Button></div>
    {ai&&<div className="rounded bg-indigo-50 dark:bg-indigo-950 p-3 text-sm">AI suggestion: <b>{ai.suggestion?.category}</b> / {ai.suggestion?.priority} (confidence {ai.suggestion?.confidence}) — {ai.suggestion?.explanation} <button type="button" className="text-indigo-600 underline" onClick={()=>{ const cat=(cats.data?.data||[]).find((c:any)=>c.name===ai.suggestion.category); setF({...f,priority:ai.suggestion.priority,categoryId:cat?.id||f.categoryId}); }}>Apply</button></div>}
  </form></Card></div>;
}
