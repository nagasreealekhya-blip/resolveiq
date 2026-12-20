"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../../lib/api";
import { Card, Spinner, ErrorBox, Badge } from "../../../components/ui";
export default function P(){
  const q=useQuery({queryKey:["ai-risk"],queryFn:()=>api("/ai/risk")});
  if(q.isLoading) return <Spinner/>;
  if(q.error) return <ErrorBox msg={(q.error as any).message}/>;
  const rows=q.data?.incidents||[];
  return <div>
    <h1 className="text-2xl font-bold mb-2">Predictive Incident Risk</h1>
    <p className="mb-3 text-sm text-slate-600 dark:text-slate-400">{q.data?.disclaimer} Method: {q.data?.method}.</p>
    <Card className="p-0 overflow-x-auto">
      {rows.length===0?<p className="p-4 text-sm text-slate-600 dark:text-slate-400">No open incidents to score.</p>:
      <table className="w-full text-sm"><thead><tr className="border-b text-left text-slate-600 dark:text-slate-400"><th className="p-3">Incident</th><th>Score</th><th>Level</th><th>Signals</th></tr></thead>
      <tbody>{rows.map((r:any)=><tr key={r.id} className="border-b dark:border-slate-800"><td className="p-3"><a className="text-indigo-600" href={`/incidents/${r.id}`}>{r.title}</a><div className="text-xs text-slate-500">{r.priority} · {r.status}</div></td><td>{r.score}</td><td><Badge value={r.level}/></td><td className="text-xs text-slate-600 dark:text-slate-400">{r.reasons.join(" · ")}</td></tr>)}</tbody></table>}
    </Card>
  </div>;
}
