"use client";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { PRIORITIES } from "@resolveiq/shared";
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, CartesianGrid } from "recharts";
import { api } from "../lib/api";
import { Card, Skeleton, ErrorBox, Button, fmtDate } from "./ui";
const COLORS=["#4f46e5","#ef4444","#f59e0b","#10b981","#06b6d4","#8b5cf6"];
function Stat({label,value,sub}:any){ return <Card><div className="text-xs uppercase tracking-wide text-slate-600 dark:text-slate-400">{label}</div><div className="text-3xl font-bold mt-1">{value??"—"}</div>{sub&&<div className="text-xs text-slate-600 dark:text-slate-400 mt-1">{sub}</div>}</Card>; }
/** Screen-reader alternative for a chart: the same numbers as a real table. */
function SrData({caption,nameKey,valueKey,rows}:any){
  return <table className="sr-only"><caption>{caption}</caption><thead><tr><th scope="col">Name</th><th scope="col">Count</th></tr></thead><tbody>
    {(rows||[]).map((r:any)=><tr key={r[nameKey]}><td>{r[nameKey]}</td><td>{r[valueKey]}</td></tr>)}
  </tbody></table>;
}
export default function Dashboard({title="Dashboard"}:any){
  const [days,setDays]=useState("30"); const [priority,setPriority]=useState(""); const [teamId,setTeamId]=useState("");
  const teams=useQuery({queryKey:["teams-mini"],queryFn:()=>api("/teams?limit=100")});
  const q=useQuery({queryKey:["dash",days,priority,teamId],queryFn:()=>api(`/analytics/overview?days=${days}${priority?`&priority=${priority}`:""}${teamId?`&teamId=${teamId}`:""}`)});
  const d=q.data;
  if(q.isLoading) return <div className="grid gap-4"><Card><Skeleton rows={3}/></Card><Card><Skeleton rows={8}/></Card></div>;
  if(q.error) return <div><ErrorBox msg={(q.error as any).message}/><Button variant="secondary" onClick={()=>q.refetch()}>Retry</Button></div>;
  const prio=(d.byPriority||[]).map((r:any)=>({name:r.priority,count:r._count}));
  const cat=(d.byCategory||[]).map((r:any)=>({name:r.category,value:r.count}));
  const cats=(d.byStatus||[]).map((r:any)=>({name:r.status,count:r._count}));
  return <div>
    <div className="flex flex-wrap items-center justify-between gap-3 mb-4"><h1 className="text-2xl font-bold">{title}</h1>
      <div className="flex flex-wrap gap-2">
        <select aria-label="Date range" value={days} onChange={e=>setDays(e.target.value)} className="w-36 max-w-full"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></select>
        <select aria-label="Priority filter" value={priority} onChange={e=>setPriority(e.target.value)} className="w-36 max-w-full"><option value="">All priorities</option>{PRIORITIES.map(p=><option key={p}>{p}</option>)}</select>
        <select aria-label="Team filter" value={teamId} onChange={e=>setTeamId(e.target.value)} className="w-44 max-w-full"><option value="">All teams</option>{(teams.data?.data||[]).map((t:any)=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
      </div></div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
      <Stat label="Total incidents" value={d.total}/><Stat label="Open / active" value={d.open}/><Stat label="Critical incidents" value={d.critical}/><Stat label="Resolved (+closed)" value={d.resolvedPlusClosed}/>
      <Stat label="Overdue" value={d.overdue}/><Stat label="SLA compliance %" value={d.slaCompliance} sub="resolved within deadline"/><Stat label="Avg response (min)" value={d.avgResponseMinutes}/><Stat label="Avg resolution (min)" value={d.avgResolutionMinutes}/>
    </div>
    <div className="grid lg:grid-cols-2 gap-4">
      {/* Charts are decorative: the card heading names them and the same data is available in tables/analytics. */}
      <Card><h3 className="font-semibold mb-2">Incident trend</h3><div aria-hidden="true"><ResponsiveContainer width="100%" height={260}><LineChart data={d.trend}><CartesianGrid strokeDasharray="3 3"/><XAxis dataKey="date"/><YAxis/><Tooltip/><Line type="monotone" dataKey="count" stroke="#4f46e5"/></LineChart></ResponsiveContainer></div><SrData caption="Incident trend by date" nameKey="date" valueKey="count" rows={d.trend}/></Card>
      <Card><h3 className="font-semibold mb-2">By priority</h3><div aria-hidden="true"><ResponsiveContainer width="100%" height={260}><BarChart data={prio}><XAxis dataKey="name"/><YAxis/><Tooltip/><Bar dataKey="count" fill="#4f46e5"/></BarChart></ResponsiveContainer></div><SrData caption="Incidents by priority" nameKey="name" valueKey="count" rows={prio}/></Card>
      <Card><h3 className="font-semibold mb-2">By category</h3><div aria-hidden="true"><ResponsiveContainer width="100%" height={260}><PieChart><Pie data={cat} dataKey="value" nameKey="name" outerRadius={90} label rootTabIndex={-1}>{cat.map((_:any,i:number)=><Cell key={i} fill={COLORS[i%COLORS.length]}/>)}</Pie><Tooltip/></PieChart></ResponsiveContainer></div><SrData caption="Incidents by category" nameKey="name" valueKey="value" rows={cat}/></Card>
      <Card><h3 className="font-semibold mb-2">By status</h3><div aria-hidden="true"><ResponsiveContainer width="100%" height={260}><BarChart data={cats}><XAxis dataKey="name"/><YAxis/><Tooltip/><Bar dataKey="count" fill="#10b981"/></BarChart></ResponsiveContainer></div><SrData caption="Incidents by status" nameKey="name" valueKey="count" rows={cats}/></Card>
    </div>
    <div className="grid lg:grid-cols-2 gap-4 mt-4">
      <Card><h3 className="font-semibold mb-2">Agent workload</h3><table className="w-full text-sm"><thead><tr className="text-left text-slate-600 dark:text-slate-400"><th className="py-1">Agent</th><th>Assigned (open)</th><th>Resolved</th></tr></thead><tbody>{(d.agentWorkload||[]).map((a:any)=><tr key={a.agentId} className="border-t dark:border-slate-800"><td className="py-1.5">{a.agent}</td><td>{a.assigned}</td><td>{a.resolved}</td></tr>)}</tbody></table></Card>
      <Card><h3 className="font-semibold mb-2">Recent activity</h3>
        {(d.recentActivity||[]).map((h:any)=><div key={h.id} className="flex justify-between border-b dark:border-slate-800 py-1.5 text-sm"><span>{h.actor?`${h.actor.firstName} ${h.actor.lastName}`:"System"} · {h.action} · {h.incident?.id?<a className="text-indigo-600 underline" href={`/incidents/${h.incident.id}`}>{h.incident.title}</a>:<span className="text-slate-600 dark:text-slate-400">deleted incident</span>}</span><span className="text-slate-600 dark:text-slate-400">{fmtDate(h.createdAt)}</span></div>)}
        {!(d.recentActivity||[]).length&&<p className="text-sm text-slate-600 dark:text-slate-400">No activity yet</p>}
      </Card>
    </div>
    <p className="mt-3 text-xs text-slate-600">Metrics: {d.definitions?.slaCompliance} · {d.definitions?.avgResponse} · {d.definitions?.avgResolution}</p>
  </div>;
}
