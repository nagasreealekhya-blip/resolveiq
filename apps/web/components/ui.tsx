"use client";
import React, { createContext, useContext, useState, useCallback, useEffect, useId, useRef } from "react";
export function Button({children,onClick,variant="primary",type,disabled,className="",autoFocus,...rest}:any){
  const styles:Record<string,string>={primary:"bg-indigo-600 text-white hover:bg-indigo-700",secondary:"bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700",danger:"bg-red-600 text-white hover:bg-red-700",ghost:"hover:bg-slate-200 dark:hover:bg-slate-800"};
  return <button type={type||"button"} disabled={disabled} onClick={onClick} autoFocus={autoFocus} {...rest} className={`${styles[variant]||styles.primary} rounded-md px-3 py-2 text-sm font-medium disabled:opacity-50 ${className}`}>{children}</button>;
}
export const Card=({children,className="",...rest}:any)=><div {...rest} className={`rounded-xl bg-white dark:bg-slate-900 shadow-sm border border-slate-200 dark:border-slate-800 p-4 ${className}`}>{children}</div>;
const badgeColors:Record<string,string>={CRITICAL:"bg-red-100 text-red-800",HIGH:"bg-orange-100 text-orange-800",MEDIUM:"bg-yellow-100 text-yellow-800",LOW:"bg-green-100 text-green-800",OPEN:"bg-blue-100 text-blue-800",ASSIGNED:"bg-indigo-100 text-indigo-800",IN_PROGRESS:"bg-purple-100 text-purple-800",PENDING:"bg-yellow-100 text-yellow-800",RESOLVED:"bg-green-100 text-green-800",CLOSED:"bg-slate-200 text-slate-700",REOPENED:"bg-red-100 text-red-800",PUBLISHED:"bg-green-100 text-green-800",DRAFT:"bg-slate-200 text-slate-700"};
export function Badge({value}:any){ return <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${badgeColors[value]||"bg-slate-100 text-slate-700"}`}>{value}</span>; }
export function Spinner(){ return <div className="py-10 text-center text-sm text-slate-600 dark:text-slate-400" role="status">Loading…</div>; }
export function Skeleton({rows=6}:any){ return <div className="p-4 space-y-3" aria-hidden="true">{Array.from({length:rows}).map((_,i)=><div key={i} className="h-4 animate-pulse rounded bg-slate-200 dark:bg-slate-800" style={{width:`${90-(i%3)*12}%`}}/>)}</div>; }
export function Empty({msg="No records found"}:any){ return <div className="py-10 text-center text-sm text-slate-600 dark:text-slate-400">{msg}</div>; }
export function ErrorBox({msg}:any){ return msg?<div role="alert" className="mb-4 rounded-md bg-red-50 border border-red-200 text-red-700 px-3 py-2 text-sm">{msg}</div>:null; }

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Accessible dialog: labelled by its title, focus moves into it on open,
 * Tab/Shift+Tab are trapped, Escape closes it, and focus returns to the
 * trigger on close. Backdrop click closes too.
 */
export function Modal({open,onClose,title,children}:any){
  const ref=useRef<HTMLDivElement>(null);
  const titleId=useId();
  const lastFocused=useRef<HTMLElement|null>(null);
  // Keep the latest onClose without re-running the focus effect on every parent render
  // (a re-run would steal focus back to the first field while the user types).
  const closeRef=useRef(onClose);
  useEffect(()=>{ closeRef.current=onClose; });
  useEffect(()=>{
    if(!open) return;
    lastFocused.current=document.activeElement as HTMLElement;
    const el=ref.current;
    const focusables=()=>Array.from(el?.querySelectorAll<HTMLElement>(FOCUSABLE)||[]).filter(n=>n.getClientRects().length>0);
    // Respect an element that claimed focus (autoFocus); otherwise prefer the first form control,
    // then any focusable element, so a form dialog opens on its first field.
    if(el && !el.contains(document.activeElement)){
      const preferred=el.querySelector<HTMLElement>("[autofocus], input, select, textarea");
      (preferred || focusables()[0] || el).focus();
    }
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==="Escape"){ e.stopPropagation(); closeRef.current?.(); return; }
      if(e.key!=="Tab"||!el) return;
      const f=focusables();
      if(!f.length){ e.preventDefault(); el.focus(); return; }
      const first=f[0], last=f[f.length-1];
      if(e.shiftKey && (document.activeElement===first||document.activeElement===el)){ e.preventDefault(); last.focus(); }
      else if(!e.shiftKey && document.activeElement===last){ e.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown",onKey);
    return ()=>{ document.removeEventListener("keydown",onKey); lastFocused.current?.focus?.(); };
  },[open]);
  if(!open) return null;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onMouseDown={e=>{ if(e.target===e.currentTarget) onClose?.(); }}>
    <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl bg-white dark:bg-slate-900 p-5 shadow-xl outline-none">
      <div className="mb-4 flex items-center justify-between"><h3 id={titleId} className="text-lg font-semibold">{title}</h3><button onClick={onClose} aria-label="Close dialog" className="text-xl leading-none">×</button></div>
      {children}
    </div></div>;
}
/** Destructive-action confirmation. Replaces window.confirm so the dialog is
  styled, focus-managed by Modal (Cancel is focused first), and names the record. */
export function ConfirmDialog({open,title="Are you sure?",message,confirmLabel="Delete",busy,onConfirm,onCancel}:any){
  return <Modal open={open} onClose={onCancel} title={title}>
    <p className="text-sm text-slate-600 dark:text-slate-300">{message}</p>
    <div className="flex justify-end gap-2 pt-4">
      <Button variant="secondary" onClick={onCancel} disabled={busy} autoFocus>Cancel</Button>
      <Button variant="danger" onClick={onConfirm} disabled={busy}>{busy?"Working…":confirmLabel}</Button>
    </div>
  </Modal>;
}
const ToastCtx=createContext<(m:string)=>void>(()=>{});
export const useToast=()=>useContext(ToastCtx);
export function ToastProvider({children}:any){
  const [msgs,setMsgs]=useState<{id:number;text:string}[]>([]);
  const push=useCallback((text:string)=>{ const id=Date.now()+Math.random(); setMsgs(m=>[...m,{id,text}]); setTimeout(()=>setMsgs(m=>m.filter(x=>x.id!==id)),4000); },[]);
  return <ToastCtx.Provider value={push}>{children}<div className="fixed bottom-4 right-4 z-[60] space-y-2" aria-live="polite">{msgs.map(m=><div key={m.id} className="rounded-lg bg-slate-900 text-white px-4 py-2 text-sm shadow-lg">{m.text}</div>)}</div></ToastCtx.Provider>;
}

/**
 * Labelled form field: one label bound to the control (htmlFor/id), an optional
 * required marker, and an error message announced via aria-describedby + role=alert.
 */
export function Field({label,children,required,error}:any){
  const autoId=useId();
  const id=`field-${autoId}`;
  const errId=`${id}-error`;
  const control=React.isValidElement(children)
    ? React.cloneElement(children as React.ReactElement<any>,{ id, "aria-invalid":error?true:undefined, "aria-describedby":error?errId:undefined })
    : children;
  return <div>
    <div className="mb-1 flex items-center gap-1">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {required&&<span className="text-red-600" aria-hidden="true">*</span>}
    </div>
    {control}
    {error&&<p id={errId} role="alert" className="mt-1 text-xs text-red-600">{error}</p>}
  </div>;
}
export function fmtDate(d:any){ return d?new Date(d).toLocaleString():"—"; }
export function userName(u:any){ return u?`${u.firstName||""} ${u.lastName||""}`.trim()||u.email:"—"; }
