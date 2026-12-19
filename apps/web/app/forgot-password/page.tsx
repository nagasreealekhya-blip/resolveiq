"use client";
import { useState } from "react"; import Link from "next/link";
import { post } from "../../lib/api"; import { Button, Card, ErrorBox } from "../../components/ui";
export default function Forgot(){
  const [email,setEmail]=useState(""); const [res,setRes]=useState<any>(null); const [err,setErr]=useState("");
  const submit=async(e:any)=>{e.preventDefault(); try{ setRes(await post("/auth/forgot-password",{email,password:"x"})); }catch(x:any){setErr(x.message)}};
  return <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4"><Card className="w-full max-w-sm"><h1 className="text-xl font-bold mb-3">Forgot password</h1><ErrorBox msg={err}/>
  <form onSubmit={submit} className="space-y-3"><div><label htmlFor="forgot-email">Email</label><input id="forgot-email" type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></div><Button type="submit">Request reset</Button></form>
  {res&&<div className="mt-3 text-sm bg-green-50 border border-green-200 rounded p-3">Reset requested.{res.resetToken&&<div className="mt-2">Dev token: <code className="break-all">{res.resetToken}</code><br/><Link className="text-indigo-600" href={`/reset-password?token=${res.resetToken}`}>Open reset page →</Link></div>}</div>}
  <p className="mt-3 text-sm"><Link className="text-indigo-600" href="/login">Back to login</Link></p></Card></div>;
}
