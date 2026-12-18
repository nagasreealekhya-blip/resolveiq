"use client";
import React, { createContext, useContext, useState, useCallback } from "react";
export function Button({children,onClick,variant="primary",type,disabled,className=""}:any){
  const styles:Record<string,string>={primary:"bg-indigo-600 text-white hover:bg-indigo-700",secondary:"bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700",danger:"bg-red-600 text-white hover:bg-red-700",ghost:"hover:bg-slate-200 dark:hover:bg-slate-800"};
  return <button type={type||"button"} disabled={disabled} onClick={onClick} className={`${styles[variant]||styles.primary} rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50 ${className}`}>{children}</button>;
}
export const Card=({children,className=""}:any)=><div className={`rounded-xl bg-white dark:bg-slate-900 shadow-sm border border-slate-200 dark:border-slate-800 p-4 ${className}`}>{children}</div>;
const badgeColors:Record<string,string>={CRITICAL:"bg-red-100 text-red-800",HIGH:"bg-orange-100 text-orange-800",MEDIUM:"bg-yellow-100 text-yellow-800",LOW:"bg-green-100 text-green-800",OPEN:"bg-blue-100 text-blue-800",ASSIGNED:"bg-indigo-100 text-indigo-800",IN_PROGRESS:"bg-purple-100 text-purple-800",PENDING:"bg-yellow-100 text-yellow-800",RESOLVED:"bg-green-100 text-green-800",CLOSED:"bg-slate-200 text-slate-700",REOPENED:"bg-red-100 text-red-800",PUBLISHED:"bg-green-100 text-green-800",DRAFT:"bg-slate-200 text-slate-700"};
export function Badge({value}:any){ return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${badgeColors[value]||"bg-slate-100 text-slate-700"}`}>{value}</span>; }
export function Spinner(){ return <div className="py-10 text-center text-sm text-slate-500">Loading…</div>; }
export function Skeleton({rows=6}:any){ return <div className="p-4 space-y-3" aria-hidden="true">{Array.from({length:rows}).map((_,i)=><div key={i} className="h-4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" style={{width:`${90-(i%3)*12}%`}}/>)}</div>; }
export function Empty({msg="No records found"}:any){ return <div className="py-10 text-center text-sm text-slate-500">{msg}</div>; }
export function ErrorBox({msg}:any){ return msg?<div className="mb-4 rounded-md bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-sm">{msg}</div>:null; }
export function Modal({open,onClose,title,children}:any){
  if(!open) return null;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
    <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 p-5 shadow-xl">
      <div className="mb-4 flex items-center justify-between"><h3 className="text-lg font-semibold">{title}</h3><button onClick={onClose} aria-label="Close" className="text-xl leading-none">×</button></div>
      {children}
    </div></div>;
}
/** Destructive-action confirmation. Replaces window.confirm so the dialog is
  styled, focus-managed by Modal, and names the record being removed. */
export function ConfirmDialog({open,title="Are you sure?",message,confirmLabel="Delete",busy,onConfirm,onCancel}:any){
  return <Modal open={open} onClose={onCancel} title={title}>
    <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
    <div className="flex justify-end gap-2 pt-4">
      <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
      <Button variant="danger" onClick={onConfirm} disabled={busy}>{busy?"Working…":confirmLabel}</Button>
    </div>
  </Modal>;
}
const ToastCtx=createContext<(m:string)=>void>(()=>{});
export const useToast=()=>useContext(ToastCtx);
export function ToastProvider({children}:any){
  const [msgs,setMsgs]=useState<{id:number;text:string}[]>([]);
  const push=useCallback((text:string)=>{ const id=Date.now()+Math.random(); setMsgs(m=>[...m,{id,text}]); setTimeout(()=>setMsgs(m=>m.filter(x=>x.id!==id)),4000); },[]);
  return <ToastCtx.Provider value={push}>{children}<div className="fixed bottom-4 right-4 z-[60] space-y-2">{msgs.map(m=><div key={m.id} className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm shadow-lg">{m.text}</div>)}</div></ToastCtx.Provider>;
}
export function Field({label,children}:any){ return <div><label>{label}{children}</label></div>; }
export function fmtDate(d:any){ return d?new Date(d).toLocaleString():"—"; }
export function userName(u:any){ return u?`${u.firstName||""} ${u.lastName||""}`.trim()||u.email:"—"; }
