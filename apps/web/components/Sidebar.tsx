"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { LayoutDashboard, Ticket, PlusCircle, BookOpen, Bell, Users, BarChart3, Settings, Shield, Layers, RefreshCcw, FileText, Award, User, ListTodo, CheckSquare, Zap } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ROLES } from "@resolveiq/shared";
import { api, post } from "../lib/api";
import { useNotificationStream } from "../lib/useNotificationStream";

type Role = (typeof ROLES)[number];
export const NAV:{href:string;label:string;icon:any;roles?:Role[]}[]=[
  {href:"/dashboard",label:"Dashboard",icon:LayoutDashboard},
  {href:"/incidents",label:"Incidents",icon:Ticket},
  {href:"/my-incidents",label:"My Incidents",icon:ListTodo},
  {href:"/incidents/new",label:"New Incident",icon:PlusCircle},
  {href:"/service-requests",label:"Service Requests",icon:FileText},
  {href:"/service-catalog",label:"Service Catalog",icon:BookOpen},
  {href:"/knowledge-base",label:"Knowledge Base",icon:BookOpen},
  {href:"/problems",label:"Problems",icon:Layers},
  {href:"/changes",label:"Changes",icon:RefreshCcw},
  {href:"/notifications",label:"Notifications",icon:Bell},
  {href:"/ai-risk",label:"Predictive Risk",icon:Shield},
  {href:"/ai-evaluation",label:"AI Evaluation",icon:BarChart3},
  {href:"/assets",label:"Assets",icon:Layers,roles:["AGENT","MANAGER","SUPER_ADMIN"]},
  {href:"/risks",label:"Risks",icon:Shield,roles:["AGENT","MANAGER","SUPER_ADMIN"]},
  {href:"/infrastructure",label:"Infrastructure",icon:Settings,roles:["MANAGER","SUPER_ADMIN"]},
  {href:"/analytics",label:"Analytics",icon:BarChart3,roles:["MANAGER","SUPER_ADMIN"]},
  {href:"/service-scorecards",label:"Scorecards",icon:Award,roles:["MANAGER","SUPER_ADMIN"]},
  {href:"/agent/workload",label:"Agent Workload",icon:ListTodo,roles:["AGENT","MANAGER","SUPER_ADMIN"]},
  {href:"/manager/teams",label:"Manager Teams",icon:Users,roles:["MANAGER","SUPER_ADMIN"]},
  {href:"/manager/performance",label:"Performance",icon:BarChart3,roles:["MANAGER","SUPER_ADMIN"]},
  {href:"/manager/approvals",label:"Approvals",icon:CheckSquare,roles:["MANAGER","SUPER_ADMIN"]},
  {href:"/admin/users",label:"Users",icon:Users,roles:["SUPER_ADMIN"]},
  {href:"/admin/roles",label:"Roles",icon:Shield,roles:["SUPER_ADMIN"]},
  {href:"/admin/permissions",label:"Permissions",icon:Shield,roles:["SUPER_ADMIN"]},
  {href:"/admin/categories",label:"Categories",icon:Layers,roles:["SUPER_ADMIN"]},
  {href:"/admin/priorities",label:"Priorities",icon:Layers,roles:["SUPER_ADMIN"]},
  {href:"/admin/sla",label:"SLA Policies",icon:Settings,roles:["SUPER_ADMIN","MANAGER"]},
  {href:"/admin/service-catalog",label:"Catalog Admin",icon:Settings,roles:["SUPER_ADMIN","MANAGER"]},
  {href:"/admin/workflows",label:"Automation",icon:Zap,roles:["SUPER_ADMIN"]},
  {href:"/admin/audit-logs",label:"Audit Logs",icon:Shield,roles:["SUPER_ADMIN"]},
  {href:"/admin/settings",label:"Settings",icon:Settings,roles:["SUPER_ADMIN"]},
  {href:"/settings",label:"My Settings",icon:Settings},
  {href:"/profile",label:"Profile",icon:User},
];
export default function Sidebar({user}:any){
  const path=usePathname(); const [unread,setUnread]=useState(0); const [dark,setDark]=useState(false);
  const qc=useQueryClient();
  const refresh=useCallback(()=>{
    api("/notifications/unread-count").then((d:any)=>setUnread(d.unread||0)).catch(()=>{});
    qc.invalidateQueries({queryKey:["notifs"]});
  },[qc]);
  useEffect(()=>{ refresh(); },[path, refresh]);
  // Real-time badge: pushed over SSE, with bounded polling if the stream stays down.
  useNotificationStream(refresh);
  const visible=NAV.filter(n=>!n.roles||n.roles.some((r:string)=>user?.roles?.includes(r)));
  const logout=async()=>{ await post("/auth/logout",{}).catch(()=>{}); location.href="/login"; };
  return <aside className="flex h-full w-64 flex-col bg-slate-900 text-slate-200">
    <div className="px-5 py-4 text-xl font-bold text-white">Resolve<span className="text-indigo-400">IQ</span></div>
    <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 space-y-1 pb-4">
      {visible.map((n:any)=>{ const Icon=n.icon; const active=path===n.href||(n.href!=="/dashboard"&&path.startsWith(n.href+"/")); return <Link key={n.href} href={n.href} className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm ${active?"bg-indigo-600 text-white":"hover:bg-slate-800"}`}><Icon size={17}/><span>{n.label}</span>{n.href==="/notifications"&&unread>0&&<span className="ml-auto rounded-full bg-red-600 px-2 text-xs text-white">{unread}</span>}</Link>; })}
    </nav>
    <div className="border-t border-slate-800 p-4 text-sm">
      <button onClick={()=>{setDark(!dark);document.documentElement.classList.toggle("dark",!dark);}} aria-pressed={dark} className="mb-2 w-full rounded-md bg-slate-800 px-3 py-1.5">{dark?"☀️ Light":"🌙 Dark"}</button>
      <div className="font-medium text-white">{user?.firstName} {user?.lastName}</div><div className="text-xs text-slate-400">{user?.email} · {user?.roles?.join(", ")}</div>
      <button onClick={logout} className="mt-2 w-full rounded-md bg-slate-800 px-3 py-1.5 hover:bg-slate-700">Logout</button>
    </div>
  </aside>;
}
