"use client";
import { useState } from "react";
import Link from "next/link";
import { post } from "../../lib/api";
import { Button, Card, ErrorBox } from "../../components/ui";
export default function Login(){
  const [form,setForm]=useState({email:"",password:""}); const [err,setErr]=useState("");
  const [challenge,setChallenge]=useState<string|null>(null);
  const [code,setCode]=useState(""); const [recovery,setRecovery]=useState(false); const [busy,setBusy]=useState(false);
  const submit=async(e:any)=>{ e.preventDefault(); setErr(""); setBusy(true); try{ const out=await post("/auth/login",form); if(out?.mfaRequired){ setChallenge(out.challengeToken); } else location.href="/dashboard"; }catch(x:any){ setErr(x.message); }finally{ setBusy(false); } };
  const verify=async(e:any)=>{ e.preventDefault(); setErr(""); setBusy(true); try{ await post("/auth/mfa/verify", recovery?{challengeToken:challenge,recoveryCode:code}:{challengeToken:challenge,code}); location.href="/dashboard"; }catch(x:any){ setErr(x.message); }finally{ setBusy(false); } };
  return <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4"><Card className="w-full max-w-sm">
    <h1 className="text-2xl font-bold mb-1">Resolve<span className="text-indigo-600">IQ</span></h1><p className="text-sm text-slate-600 dark:text-slate-400 mb-4">{challenge?"Two-factor verification":"Sign in to IT Service Management"}</p>
    <ErrorBox msg={err}/>
    {!challenge ? <form onSubmit={submit} className="space-y-3">
      <div><label>Email<input type="email" required value={form.email} onChange={e=>setForm({...form,email:e.target.value})} placeholder="you@company.local"/></label></div>
      <div><label>Password<input type="password" required value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/></label></div>
      <Button type="submit" disabled={busy} className="w-full">Sign in</Button>
    </form> : <form onSubmit={verify} className="space-y-3">
      <div><label>{recovery?"Recovery code":"6-digit code"}<input autoFocus autoComplete="one-time-code" inputMode={recovery?"text":"numeric"} required value={code} onChange={e=>setCode(recovery?e.target.value:e.target.value.replace(/\D/g,""))} maxLength={recovery?undefined:6}/></label></div>
      <Button type="submit" disabled={busy} className="w-full">Verify</Button>
      <button type="button" className="text-sm text-indigo-600" onClick={()=>{setRecovery(!recovery);setCode("");}}>{recovery?"Use authenticator code":"Use a recovery code"}</button>
    </form>}
    <div className="mt-4 flex justify-between text-sm"><Link className="text-indigo-600" href="/register">Create account</Link><Link className="text-indigo-600" href="/forgot-password">Forgot password?</Link></div>
    <div className="mt-4 rounded bg-slate-50 dark:bg-slate-800 p-3 text-xs text-slate-600 dark:text-slate-400">Demo (after seed): admin@resolveiq.local / Admin@12345<br/>manager@ / agent@ / employee@resolveiq.local</div>
  </Card></div>;
}
