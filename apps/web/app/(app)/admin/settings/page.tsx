"use client";
import { Card } from "../../../../components/ui"; import { useQuery } from "@tanstack/react-query"; import { api } from "../../../../lib/api";
export default function AdminSettings(){
  const h=useQuery({queryKey:["health"],queryFn:()=>api("/health")});
  const ai=useQuery({queryKey:["aihealth2"],queryFn:()=>api("/ai/health")});
  return <div className="max-w-2xl"><h1 className="text-2xl font-bold mb-4">Admin Settings</h1>
  <Card className="space-y-2 text-sm"><div>API status: <b>{h.data?.status||"…"}</b> · Database: <b>{h.data?.database||"…"}</b></div>
  <div>Ollama: <b>{ai.data?.ollama?"online":"offline (fallback)"}</b> · Model: {ai.data?.model}</div>
  <p className="text-slate-600 dark:text-slate-400">Runtime configuration is via environment variables (.env) — see docs/installation.md. Secrets are never edited through the UI.</p></Card></div>;
}
