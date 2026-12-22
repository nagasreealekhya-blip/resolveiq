"use client";
import { useState } from "react"; import { useQuery, useQueryClient } from "@tanstack/react-query";
import { PRIORITIES } from "@resolveiq/shared";
import { api, post } from "../../../lib/api";
import { Button, Card, Spinner, Empty, ErrorBox, Badge, Field, Modal, useToast, fmtDate, userName } from "../../../components/ui";
export default function SRs(){
  const qc=useQueryClient(); const toast=useToast();
  const [search,setSearch]=useState(""); const [status,setStatus]=useState(""); const [open,setOpen]=useState(false); const [f,setF]=useState<any>({category:"Software installation"}); const [err,setErr]=useState(""); const [busy,setBusy]=useState("");
  const users=useQuery({queryKey:["users-sr"],queryFn:()=>api("/users?limit=100")});
  const q=useQuery({queryKey:["srs",search,status],queryFn:()=>api(`/service-requests?search=${encodeURIComponent(search)}&status=${status}&limit=50`)});
  const rows=q.data?.data||[];
  const act=async(id:string,action:string)=>{ if(busy) return; setBusy(id+action); try{ await post(`/service-requests/${id}/approve`,{action}); toast("Done"); qc.invalidateQueries({queryKey:["srs"]}); }catch(e:any){toast(e.message)} finally{ setBusy(""); } };
  return <div>
    <div className="mb-4 flex flex-wrap justify-between gap-3"><h1 className="text-2xl font-bold">Service Requests</h1>
    <div className="flex gap-2"><input placeholder="Search…" className="w-52" value={search} onChange={e=>setSearch(e.target.value)}/>
    <select aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value)} className="w-44"><option value="">All statuses</option>{["OPEN","PENDING_APPROVAL","APPROVED","REJECTED","IN_PROGRESS","FULFILLED","CLOSED"].map(s=><option key={s}>{s}</option>)}</select>
    <Button onClick={()=>setOpen(true)}>+ New Request</Button></div></div>
    <ErrorBox msg={err}/>
    {q.isLoading?<Spinner/>:rows.length===0?<Card><Empty/></Card>:<Card className="p-0 overflow-x-auto"><table className="w-full text-sm">
      <thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400"><th className="px-4 py-3">Title</th><th>Category</th><th>Status</th><th>Priority</th><th>Requester</th><th>Approver</th><th>Created</th><th>Actions</th></tr></thead>
      <tbody>{rows.map((r:any)=><tr key={r.id} className="border-b dark:border-slate-800"><td className="px-4 py-3 font-medium">{r.title}</td><td>{r.category}</td><td><Badge value={r.status}/></td><td><Badge value={r.priority}/></td><td>{userName(r.requester)}</td><td>{userName(r.approver)}</td><td>{fmtDate(r.createdAt)}</td>
      <td className="whitespace-nowrap">{(["PENDING_APPROVAL","OPEN"].includes(r.status))&&<><Button variant="ghost" disabled={!!busy} onClick={()=>act(r.id,"approve")}>Approve</Button> <Button variant="ghost" disabled={!!busy} onClick={()=>act(r.id,"reject")}>Reject</Button></>}</td></tr>)}</tbody></table></Card>}
    <Modal open={open} onClose={()=>setOpen(false)} title="New service request"><form onSubmit={async(e:any)=>{e.preventDefault(); try{ await post("/service-requests",f); toast("Created"); setOpen(false); qc.invalidateQueries({queryKey:["srs"]}); }catch(x:any){setErr(x.message)}}} className="space-y-3">
      <Field label="Title"><input required value={f.title||""} onChange={e=>setF({...f,title:e.target.value})}/></Field>
      <Field label="Description"><textarea rows={3} required value={f.description||""} onChange={e=>setF({...f,description:e.target.value})}/></Field>
      <Field label="Category"><select value={f.category} onChange={e=>setF({...f,category:e.target.value})}>{["Software installation","New employee IT access","Hardware request","Account access request","Password reset request","Application access request","General"].map(c=><option key={c}>{c}</option>)}</select></Field>
      <Field label="Priority"><select value={f.priority||"MEDIUM"} onChange={e=>setF({...f,priority:e.target.value})}>{PRIORITIES.map(p=><option key={p}>{p}</option>)}</select></Field>
      <Field label="Approver"><select value={f.approverId||""} onChange={e=>setF({...f,approverId:e.target.value||null})}><option value="">None (auto OPEN)</option>{(users.data?.data||[]).map((u:any)=><option key={u.id} value={u.id}>{userName(u)} ({u.userRoles?.map((r:any)=>r.role.name).join(",")})</option>)}</select></Field>
      <div className="flex justify-end gap-2"><Button variant="secondary" onClick={()=>setOpen(false)}>Cancel</Button><Button type="submit">Submit</Button></div>
    </form></Modal>
  </div>;
}
