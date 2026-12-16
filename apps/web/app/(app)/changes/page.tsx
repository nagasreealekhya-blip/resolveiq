"use client";
import { useState } from "react"; import { useQuery } from "@tanstack/react-query";
import { CrudPage } from "../../../components/Crud"; import { Badge, Button, useToast } from "../../../components/ui";
import { api, post } from "../../../lib/api";
function ApproveBtn({row}:any){ const toast=useToast(); return <span className="ml-2"><Button variant="ghost" onClick={async()=>{ try{ await post(`/changes/${row.id}/approve`,{action:"approve"}); toast("Approved"); location.reload(); }catch(e:any){toast(e.message)} }}>Approve</Button></span>; }
export default function P(){
  return <CrudPage title="Change Requests" endpoint="/changes"
  fields={[{name:"title",label:"Title",required:true},{name:"description",label:"Description",type:"textarea",required:true},{name:"category",label:"Category",type:"select",options:["STANDARD","NORMAL","EMERGENCY","PLANNED"]},{name:"risk",label:"Risk",type:"select",options:["LOW","MEDIUM","HIGH","CRITICAL"]},{name:"justification",label:"Justification",type:"textarea"},{name:"implementationPlan",label:"Implementation plan",type:"textarea"},{name:"rollbackPlan",label:"Rollback plan",type:"textarea"},{name:"plannedStart",label:"Planned start",type:"datetime-local"},{name:"plannedEnd",label:"Planned end",type:"datetime-local"},{name:"status",label:"Status",type:"select",options:["DRAFT","PENDING_APPROVAL","APPROVED","REJECTED","SCHEDULED","IN_PROGRESS","COMPLETED","FAILED","CANCELLED"]},{name:"approverIdsText",label:"Approver user IDs (backend field approverIds)",omit:true,placeholder:"comma-separated UUIDs (advanced)"}]}
  transform={(p:any)=>{ if(p.approverIdsText){ p.approverIds=String(p.approverIdsText).split(",").map((s:string)=>s.trim()).filter(Boolean); } delete p.approverIdsText; return p; }}
  columns={[{key:"title",label:"Title"},{key:"category",label:"Category"},{key:"risk",label:"Risk",render:(r:any)=><Badge value={r.risk}/>},{key:"status",label:"Status",render:(r:any)=><><Badge value={r.status}/><ApproveBtn row={r}/></>},{key:"plannedStart",label:"Planned start",render:(r:any)=>r.plannedStart?new Date(r.plannedStart).toLocaleString():"—"}]} />;
}
