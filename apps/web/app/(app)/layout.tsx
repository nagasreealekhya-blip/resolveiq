"use client";
import { useEffect, useState } from "react";
import { useRouter, usePathname } from "next/navigation";
import Sidebar from "../../components/Sidebar";
import { api } from "../../lib/api";
import { Spinner } from "../../components/ui";
import { Menu, Search, X } from "lucide-react";

export default function AppLayout({children}:any){
  const [user,setUser]=useState<any>(null); const [loading,setLoading]=useState(true);
  const [navOpen,setNavOpen]=useState(false);
  const router=useRouter(); const path=usePathname();
  useEffect(()=>{ api("/auth/me").then(u=>{setUser(u);setLoading(false);}).catch(()=>{setLoading(false);}); },[]);
  useEffect(()=>{ if(!loading&&!user) router.replace("/login"); },[loading,user,router]);
  // Navigating (or any route change) closes the mobile drawer.
  useEffect(()=>{ setNavOpen(false); },[path]);
  useEffect(()=>{ const onKey=(e:KeyboardEvent)=>{ if(e.key==="Escape") setNavOpen(false); }; window.addEventListener("keydown",onKey); return ()=>window.removeEventListener("keydown",onKey); },[]);
  if(loading) return <div className="min-h-screen flex items-center justify-center"><Spinner/></div>;
  if(!user) return null;
  return <div className="flex min-h-screen">
    <div className="hidden md:block sticky top-0 h-screen"><Sidebar user={user}/></div>
    {navOpen && <div className="fixed inset-0 z-50 md:hidden">
      <div className="absolute inset-0 bg-black/50" onClick={()=>setNavOpen(false)} aria-hidden="true"/>
      <div role="dialog" aria-modal="true" aria-label="Navigation" className="absolute inset-y-0 left-0 flex">
        <Sidebar user={user}/>
        <button type="button" aria-label="Close menu" onClick={()=>setNavOpen(false)} className="m-2 self-start rounded-md bg-white/90 p-2 text-slate-700"><X size={18}/></button>
      </div>
    </div>}
    <div className="flex-1 min-w-0">
      <header className="sticky top-0 z-40 flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 backdrop-blur px-4 py-3">
        <button type="button" aria-label="Open menu" onClick={()=>setNavOpen(true)} className="md:hidden rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800"><Menu size={20}/></button>
        <div className="md:hidden font-bold">ResolveIQ</div>
        <div className="relative flex-1 max-w-md"><Search size={16} className="absolute left-3 top-2.5 text-slate-500"/><input placeholder="Search incidents… (Enter)" className="pl-9" onKeyDown={e=>{ if(e.key==="Enter") router.push("/incidents?search="+encodeURIComponent((e.target as HTMLInputElement).value)); }}/></div>
        <span className="ml-auto text-xs text-slate-600 dark:text-slate-400 hidden sm:block">{path}</span>
      </header>
      <main className="p-4 md:p-6">{children}</main>
    </div>
  </div>;
}
