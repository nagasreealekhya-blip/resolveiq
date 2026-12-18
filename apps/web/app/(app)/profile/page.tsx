"use client";
import { useState } from "react"; import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, patch, post } from "../../../lib/api";
import { Button, Card, Spinner, Field, ErrorBox, useToast } from "../../../components/ui";
export default function Profile(){
  const qc=useQueryClient(); const toast=useToast(); const [err,setErr]=useState(""); const [pw,setPw]=useState<any>({});
  const [f,setF]=useState<any>(null);
  const q=useQuery({queryKey:["me"],queryFn:()=>api("/auth/me")}); const hist=useQuery({queryKey:["sess"],queryFn:()=>api("/auth/sessions")});
  if(q.isLoading||!q.data) return <Spinner/>; const u=q.data;
  const form=f||u;
  return <div className="max-w-2xl space-y-4"><h1 className="text-2xl font-bold">Profile</h1><ErrorBox msg={err}/>
  <Card><div className="text-sm space-y-1"><div><b>{u.firstName} {u.lastName}</b></div><div>{u.email}</div><div>Roles: {u.roles?.join(", ")}</div><div>Permissions: {u.permissions?.join(", ")}</div><div>Last login: {u.lastLoginAt?new Date(u.lastLoginAt).toLocaleString():"—"}</div></div>
  <form className="mt-4 space-y-3" onSubmit={async(e:any)=>{e.preventDefault(); try{ await patch("/auth/me/profile",form); toast("Profile saved"); qc.invalidateQueries({queryKey:["me"]}); }catch(x:any){setErr(x.message)}}}>
    <Field label="First name"><input value={form.firstName||""} onChange={e=>setF({...form,firstName:e.target.value})}/></Field>
    <Field label="Last name"><input value={form.lastName||""} onChange={e=>setF({...form,lastName:e.target.value})}/></Field>
    <Field label="Phone"><input value={form.phone||""} onChange={e=>setF({...form,phone:e.target.value})}/></Field>
    <Button type="submit">Save profile</Button></form></Card>
  <Card><h3 className="font-semibold mb-3">Change password</h3><form className="space-y-3" onSubmit={async(e:any)=>{e.preventDefault(); try{ await post("/auth/change-password",pw); toast("Password changed"); }catch(x:any){setErr(x.message)}}}>
    <Field label="Current password"><input type="password" required onChange={e=>setPw({...pw,currentPassword:e.target.value})}/></Field>
    <Field label="New password"><input type="password" required minLength={8} onChange={e=>setPw({...pw,newPassword:e.target.value})}/></Field>
    <Button type="submit">Change password</Button></form></Card>
  <Card><h3 className="font-semibold mb-2">Active sessions</h3>{(hist.data?.data||[]).map((s:any)=><div key={s.id} className="text-sm py-1">Session · expires {new Date(s.expiresAt).toLocaleString()}</div>)}
    <Button variant="danger" className="mt-2" onClick={async()=>{ await post("/auth/sessions/revoke-all",{}); toast("All sessions revoked — login again"); setTimeout(()=>location.href="/login",800); }}>Revoke all sessions</Button></Card>
  </div>;
}
