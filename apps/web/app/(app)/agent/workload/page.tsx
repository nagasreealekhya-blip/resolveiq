"use client";
import { useQuery } from "@tanstack/react-query"; import { api } from "../../../../lib/api";
import { Card, Spinner } from "../../../../components/ui";
export default function Workload(){
  const q=useQuery({queryKey:["wl"],queryFn:()=>api("/analytics/overview?days=30")});
  if(q.isLoading) return <Spinner/>; const d=q.data;
  return <div><h1 className="text-2xl font-bold mb-4">Workload</h1><div className="grid md:grid-cols-2 gap-4">
  <Card><h3 className="font-semibold mb-2">Agent workload</h3>{(d.agentWorkload||[]).map((a:any)=><div key={a.agentId} className="flex justify-between text-sm py-1.5 border-b dark:border-slate-800"><span>{a.agent}</span><span>{a.assigned} open · {a.resolved} resolved</span></div>)}</Card>
  <Card><h3 className="font-semibold mb-2">Team workload</h3>{(d.teamWorkload||[]).map((t:any)=><div key={t.id} className="flex justify-between text-sm py-1.5 border-b dark:border-slate-800"><span>{t.name}</span><span>{t._count.incidents} incidents</span></div>)}</Card>
  </div></div>;
}
