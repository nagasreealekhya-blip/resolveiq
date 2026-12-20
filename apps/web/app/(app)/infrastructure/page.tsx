"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { Button, Card, Spinner, ErrorBox } from "../../../components/ui";
export default function P(){
  const qc=useQueryClient();
  const q=useQuery({queryKey:["infra"],queryFn:()=>api("/infrastructure/status"),refetchInterval:30000});
  if(q.isLoading) return <Spinner/>;
  if(q.error) return <ErrorBox msg={(q.error as any).message}/>;
  const d=q.data; const c=d.counts||{};
  const row=(k:string,v:any)=><div key={k} className="flex justify-between py-2 border-b border-slate-100 dark:border-slate-800 text-sm"><span className="capitalize">{k}</span><span className="font-medium">{String(v)}</span></div>;
  return <div>
    <div className="mb-4 flex justify-between items-center"><h1 className="text-2xl font-bold">Infrastructure</h1><Button variant="secondary" onClick={()=>qc.invalidateQueries({queryKey:["infra"]})}>Refresh</Button></div>
    <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Live platform status (auto-refreshes every 30s). Restricted to infrastructure:read.</p>
    <div className="grid md:grid-cols-2 gap-4">
      <Card><h3 className="font-semibold mb-1">Services</h3>
        {row("database",d.database)}{row("ollama (AI provider)",d.ollama)}{row("AI fallback",d.aiFallback)}
        {d.ollamaModels&&row("ollama models",d.ollamaModels)}
        {row("api uptime (s)",d.uptimeSeconds)}{row("api memory (MB)",d.memoryMb)}{row("checked at",new Date(d.timestamp).toLocaleString())}
      </Card>
      <Card><h3 className="font-semibold mb-1">Operational counts</h3>
        {row("users",c.users)}{row("open incidents",c.openIncidents)}{row("critical open",c.criticalOpen)}
        {row("overdue incidents",c.overdueIncidents)}{row("assets",c.assets)}{row("open high/critical risks",c.openHighRisks)}
        {row("warranties expiring (30d)",c.warrantiesExpiring30d)}
      </Card>
    </div>
  </div>;
}
