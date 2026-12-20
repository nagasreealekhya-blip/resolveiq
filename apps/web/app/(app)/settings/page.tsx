"use client";
import { useState } from "react"; import { useQuery } from "@tanstack/react-query"; import { api, patch } from "../../../lib/api";
import { Button, Card, Field, Spinner, useToast } from "../../../components/ui";
import MfaSettings from "../../../components/MfaSettings";
export default function Settings(){
  const toast=useToast(); const [saving,setSaving]=useState(false);
  const q=useQuery({queryKey:["prefs"],queryFn:()=>api("/notifications/preferences")});
  const ai=useQuery({queryKey:["aihealth"],queryFn:()=>api("/ai/health")});
  const [f,setF]=useState<any>(null);
  if(q.isLoading) return <Spinner/>;
  const form=f||q.data;
  return <div className="max-w-2xl space-y-4"><h1 className="text-2xl font-bold">Settings</h1>
  <Card><h3 className="font-semibold mb-3">Notification preferences</h3>
    <label className="flex gap-2 items-center text-sm py-1"><input type="checkbox" className="w-4" checked={!!form.inApp} onChange={e=>setF({...form,inApp:e.target.checked})}/> In-app notifications</label>
    <label className="flex gap-2 items-center text-sm py-1"><input type="checkbox" className="w-4" checked={!!form.email} onChange={e=>setF({...form,email:e.target.checked})}/> Email notifications (adapter configurable; not sent locally)</label>
    <Button className="mt-2" disabled={saving} onClick={async()=>{ setSaving(true); await patch("/notifications/preferences",form); toast("Preferences saved"); setSaving(false); }}>Save preferences</Button></Card>
  <MfaSettings/>
  <Card><h3 className="font-semibold mb-2">AI provider</h3><p className="text-sm text-slate-600 dark:text-slate-400">Ollama: {ai.data?.ollama?"online":"offline (heuristic fallback active)"} · Model: {ai.data?.model}</p>
  <p className="text-xs text-slate-600 mt-1">Configure OLLAMA_URL / OLLAMA_MODEL in .env. Never expose local Ollama publicly.</p></Card>
  </div>;
}
