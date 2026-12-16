export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
export async function api(path:string, opts:RequestInit={}){
  const res=await fetch(API+path,{credentials:"include",headers:{...(opts.body&&!(opts.body instanceof FormData)?{"Content-Type":"application/json"}:{}),...(opts.headers||{})},...opts});
  const text=await res.text(); let data:any; try{data=JSON.parse(text)}catch{data=text}
  if(res.status===401 && typeof window!=="undefined" && !location.pathname.startsWith("/login")){ location.href="/login"; }
  if(!res.ok) throw new Error(data?.message?.join?.(", ")||data?.message||`Request failed (${res.status})`);
  return data;
}
export const post=(p:string,b:any)=>api(p,{method:"POST",body:JSON.stringify(b)});
export const patch=(p:string,b:any)=>api(p,{method:"PATCH",body:JSON.stringify(b)});
export const del=(p:string)=>api(p,{method:"DELETE"});
export function useApiPath(path:string,deps:any[]=[]){ return path; }
