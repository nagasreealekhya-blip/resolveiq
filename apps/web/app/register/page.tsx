"use client";
import { useState } from "react"; import Link from "next/link";
import { post } from "../../lib/api"; import { Button, Card, ErrorBox, Field } from "../../components/ui";
export default function Register(){
  const [f,setF]=useState<any>({}); const [err,setErr]=useState("");
  const submit=async(e:any)=>{e.preventDefault(); try{ await post("/auth/register",f); location.href="/dashboard"; }catch(x:any){setErr(x.message)}};
  return <div className="min-h-screen flex items-center justify-center bg-slate-900 p-4"><Card className="w-full max-w-sm"><h1 className="text-xl font-bold mb-4">Create account</h1><ErrorBox msg={err}/>
  <form onSubmit={submit} className="space-y-3">
    <Field label="First name"><input required onChange={e=>setF({...f,firstName:e.target.value})}/></Field>
    <Field label="Last name"><input required onChange={e=>setF({...f,lastName:e.target.value})}/></Field>
    <Field label="Email"><input type="email" required onChange={e=>setF({...f,email:e.target.value})}/></Field>
    <Field label="Phone"><input onChange={e=>setF({...f,phone:e.target.value})}/></Field>
    <Field label="Password (min 8)"><input type="password" required minLength={8} onChange={e=>setF({...f,password:e.target.value})}/></Field>
    <Button type="submit" className="w-full">Register</Button></form>
  <p className="mt-3 text-sm"><Link className="text-indigo-600" href="/login">Back to login</Link></p></Card></div>;
}
