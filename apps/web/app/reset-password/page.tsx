"use client";
import { useState, Suspense } from "react"; import { useSearchParams } from "next/navigation"; import Link from "next/link";
import { post } from "../../lib/api"; import { Button, Card, ErrorBox } from "../../components/ui";
function Inner(){
  const token=useSearchParams().get("token")||""; const [pw,setPw]=useState(""); const [err,setErr]=useState(""); const [done,setDone]=useState(false);
  const submit=async(e:any)=>{e.preventDefault(); try{ await post("/auth/reset-password",{token,password:pw}); setDone(true);}catch(x:any){setErr(x.message)}};
  return <Card className="w-full max-w-sm"><h1 className="text-xl font-bold mb-3">Reset password</h1><ErrorBox msg={err}/>
  {done?<p className="text-green-700">Password updated. <Link className="text-indigo-600" href="/login">Login</Link></p>:
  <form onSubmit={submit} className="space-y-3"><div><label htmlFor="reset-token">Token</label><input id="reset-token" value={token} readOnly/></div><div><label htmlFor="reset-password">New password</label><input id="reset-password" type="password" required minLength={8} value={pw} onChange={e=>setPw(e.target.value)}/></div><Button type="submit">Reset</Button></form>}</Card>;
}
export default function Reset(){ return <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4"><Suspense><Inner/></Suspense></div>; }
