"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query"; import { api, post } from "../../../lib/api";
import { Button, Card, Spinner, useToast } from "../../../components/ui";
export default function Scorecards(){
  const qc=useQueryClient(); const toast=useToast();
  const q=useQuery({queryKey:["scorecards"],queryFn:()=>api("/service-scorecards?days=30")});
  if(q.isLoading) return <Spinner/>;
  const cards=q.data?.cards||[];
  return <div><div className="mb-4 flex justify-between"><h1 className="text-2xl font-bold">Service Scorecards</h1><Button onClick={async()=>{ await post("/service-scorecards/snapshot",{}); toast("Snapshot saved"); qc.invalidateQueries({queryKey:["scorecards"]}); }}>Save snapshot</Button></div>
  <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">Last 30 days. Raw metrics — ticket complexity/workload differ per agent, interpret alongside workload.</p>
  <Card className="p-0 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b dark:border-slate-800 text-left text-slate-600 dark:text-slate-400"><th className="px-4 py-3">Technician</th><th>Resolved</th><th>Avg response (min)</th><th>Avg resolution (min)</th><th>SLA %</th><th>Reopened rate</th><th>Open workload</th></tr></thead>
  <tbody>{cards.map((c:any)=><tr key={c.userId} className="border-b dark:border-slate-800"><td className="px-4 py-2">{c.name}<div className="text-xs text-slate-500">{c.email}</div></td><td>{c.ticketsResolved}/{c.total}</td><td>{c.avgResponseMinutes?.toFixed?.(1)??"—"}</td><td>{c.avgResolutionMinutes?.toFixed?.(1)??"—"}</td><td>{c.slaCompliance?.toFixed?.(1)}</td><td>{(c.reopenedRate*100).toFixed(1)}%</td><td>{c.workload}</td></tr>)}</tbody></table></Card>
  <h3 className="font-semibold mt-4 mb-2">Saved snapshots ({(q.data?.saved||[]).length})</h3>
  {(q.data?.saved||[]).map((s:any)=><div key={s.id} className="text-sm py-1 border-b dark:border-slate-800">{s.user?.firstName} {s.user?.lastName} · resolved {s.ticketsResolved} · SLA {s.slaCompliance?.toFixed?.(1)}% · {new Date(s.createdAt).toLocaleString()}</div>)}
  </div>;
}
