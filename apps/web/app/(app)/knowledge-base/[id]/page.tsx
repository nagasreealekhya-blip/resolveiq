"use client";
import { useQuery } from "@tanstack/react-query"; import { api } from "../../../../lib/api";
import { useParams } from "next/navigation";
import { Card, Spinner, useToast, Button } from "../../../../components/ui";
export default function Article(){
  const params = useParams<{id:string}>() as {id:string};
  const toast=useToast();
  const q=useQuery({queryKey:["article",params.id],queryFn:()=>api(`/knowledge-base/${params.id}`)});
  if(q.isLoading) return <Spinner/>; const a=q.data;
  return <div className="max-w-3xl"><Card><h1 className="text-2xl font-bold">{a.title}</h1><p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{a.category?.name} · {a.views} views · 👍{a.helpfulCount} 👎{a.unhelpfulCount}</p>
  <div className="mt-4 whitespace-pre-wrap text-sm">{a.body}</div>
  <div className="mt-4 flex gap-2"><Button variant="secondary" onClick={async()=>{ await api(`/knowledge-base/${a.id}/feedback`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({helpful:true})}); toast("Thanks for feedback"); }}>👍 Helpful</Button>
  <Button variant="secondary" onClick={async()=>{ await api(`/knowledge-base/${a.id}/feedback`,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({helpful:false})}); toast("Feedback recorded"); }}>👎 Not helpful</Button></div></Card>
  {a.related?.length>0&&<Card className="mt-4"><h3 className="font-semibold mb-2">Related</h3>{a.related.map((r:any)=><div key={r.id}><a className="text-indigo-600" href={`/knowledge-base/${r.id}`}>{r.title}</a></div>)}</Card>}</div>;
}
