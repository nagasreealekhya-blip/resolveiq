"use client";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Sidebar from "../../components/Sidebar";
import { api } from "../../lib/api";
import { Spinner } from "../../components/ui";
import { Search } from "lucide-react";

export default function AppLayout({children}:any){
  const [user,setUser]=useState<any>(null); const [loading,setLoading]=useState(true);
  const router=useRouter(); const path=usePathname();
  useEffect(()=>{ api("/auth/me").then(u=>{setUser(u);setLoading(false);}).catch(()=>{setLoading(false);}); },[]);
  useEffect(()=>{ if(!loading&&!user) router.replace("/login"); },[loading,user,router]);
  if(loading) return <div className="min-h-screen flex items-center justify-center"><Spinner/></div>;
  if(!user) return null;
  return <div className="flex min-h-screen">
    <div className="hidden md:block sticky top-0 h-screen"><Sidebar user={user}/></div>
    <div className="flex-1 min-w-0">
      <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur px-4 py-3">
        <div className="md:hidden font-bold">ResolveIQ</div>
        <div className="relative flex-1 max-w-md"><Search size={16} className="absolute left-3 top-2.5 text-slate-400"/><input placeholder="Search incidents… (Enter)" className="pl-9" onKeyDown={e=>{ if(e.key==="Enter") router.push("/incidents?search="+encodeURIComponent((e.target as HTMLInputElement).value)); }}/></div>
        <span className="ml-auto text-xs text-slate-500 hidden sm:block">{path}</span>
      </header>
      <main className="p-4 md:p-6">{children}</main>
    </div>
  </div>;
}
