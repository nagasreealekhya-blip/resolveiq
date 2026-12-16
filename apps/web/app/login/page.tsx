"use client";
import { useState } from "react";
import Link from "next/link";
import { post } from "../../lib/api";
import { Button, Card, ErrorBox } from "../../components/ui";
export default function Login(){
  const [form,setForm]=useState({email:"",password:""}); const [err,setErr]=useState("");
  const submit=async(e:any)=>{ e.preventDefault(); setErr(""); try{ await post("/auth/login",form); location.href="/dashboard"; }catch(x:any){ setErr(x.message); } };
  return <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4"><Card className="w-full max-w-sm">
    <h1 className="text-2xl font-bold mb-1">Resolve<span className="text-indigo-600">IQ</span></h1><p className="text-sm text-slate-500 mb-4">Sign in to IT Service Management</p>
    <ErrorBox msg={err}/>
    <form onSubmit={submit} className="space-y-3">
      <div><label>Email</label><input type="email" required value={form.email} onChange={e=>setForm({...form,email:e.target.value})} placeholder="you@company.local"/></div>
      <div><label>Password</label><input type="password" required value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></div>
      <Button type="submit" className="w-full">Sign in</Button>
    </form>
    <div className="mt-4 flex justify-between text-sm"><Link className="text-indigo-600" href="/register">Create account</Link><Link className="text-indigo-600" href="/forgot-password">Forgot password?</Link></div>
    <div className="mt-4 rounded bg-slate-50 dark:bg-slate-800 p-3 text-xs text-slate-500">Demo (after seed): admin@resolveiq.local / Admin@12345<br/>manager@ / agent@ / employee@resolveiq.local</div>
  </Card></div>;
}
