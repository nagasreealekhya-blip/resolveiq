"use client";
import { useQuery, useQueryClient } from "@tanstack/react-query"; import { api, patch } from "../../../lib/api";
import { Button, Card, Spinner, Empty, Badge, fmtDate, useToast } from "../../../components/ui";
export default function Notifications(){
  const qc=useQueryClient(); const toast=useToast();
  const q=useQuery({queryKey:[" notifs".trim()],queryFn:()=>api("/notifications?limit=50")});
  const rows=q.data?.data||[];
  const mark=async(id?:string)=>{ id?await patch(`/notifications/${id}/read`,{}):await patch("/notifications/read-all",{}); qc.invalidateQueries(); toast("Marked read"); };
  return <div><div className="mb-4 flex justify-between"><h1 className="text-2xl font-bold">Notifications <span className="text-sm text-slate-600">({q.data?.unread||0} unread)</span></h1><Button variant="secondary" onClick={()=>mark()}>Mark all read</Button></div>
  {q.isLoading?<Spinner/>:rows.length===0?<Card><Empty msg="No notifications"/></Card>:<Card><div className="space-y-2">{rows.map((n:any)=><div key={n.id} className={`flex justify-between gap-3 border-b dark:border-slate-800 py-2 ${n.isRead?"opacity-60":""}`}>
    <div><div className="font-medium text-sm">{n.title}</div><div className="text-sm text-slate-600 dark:text-slate-400">{n.body}</div><div className="text-xs text-slate-500">{n.type} · {fmtDate(n.createdAt)}</div></div>
    <div className="flex flex-col items-end gap-1"><Badge value={n.isRead?"READ":"UNREAD"}/>{n.link&&<a className="text-indigo-600 text-sm" href={n.link}>Open</a>}{!n.isRead&&<Button variant="ghost" onClick={()=>mark(n.id)}>Mark read</Button>}</div>
  </div>)}</div></Card>}</div>;
}
