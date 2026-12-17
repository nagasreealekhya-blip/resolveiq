"use client";
import { useState } from "react";
import { CrudPage } from "../../../../components/Crud";
import { StepUpModal } from "../../../../components/StepUp";
import { Button, useToast } from "../../../../components/ui";
import { api } from "../../../../lib/api";

export default function P(){
  const toast=useToast();
  const [resetFor,setResetFor]=useState<any>(null);
  const resetMfa=async(token:string)=>{
    if(!resetFor) return;
    try{ await api(`/users/${resetFor.id}/mfa/reset`,{method:"POST",headers:{"x-step-up-token":token}}); toast(`MFA reset for ${resetFor.email}`); }
    catch(e:any){ toast(e.message); }
    finally{ setResetFor(null); }
  };
  return <>
    <CrudPage title="Users" endpoint="/users"
      fields={[{name:"firstName",label:"First name",required:true},{name:"lastName",label:"Last name",required:true},{name:"email",label:"Email",type:"email",required:true},{name:"phone",label:"Phone"},{name:"password",label:"Password (required for new users)",placeholder:"min 8 chars — no default issued"},{name:"rolesText",label:"Roles (comma: EMPLOYEE,AGENT,MANAGER)",omit:false}]}
      transform={(p:any)=>{ const r=String(p.rolesText||"").split(",").map((s:string)=>s.trim().toUpperCase()).filter(Boolean); p.roles=r.length?r:undefined; delete p.rolesText; if(!p.password) delete p.password; return p; }}
      columns={[{key:"email",label:"Email"},{key:"firstName",label:"Name",render:(r:any)=>`${r.firstName} ${r.lastName}`},{key:"roles",label:"Roles",render:(r:any)=>r.userRoles?.map((x:any)=>x.role.name).join(", ")||"—"},{key:"isActive",label:"Active"}]}
      rowActions={(r:any)=><Button variant="ghost" onClick={()=>setResetFor(r)}>Reset MFA</Button>} />
    <StepUpModal open={!!resetFor} reason={`Reset MFA for ${resetFor?.email||""}? Their sessions will be revoked.`} onClose={()=>setResetFor(null)} onGranted={resetMfa} />
  </>;
}
