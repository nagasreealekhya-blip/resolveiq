"use client";
import { CrudPage } from "../../../../components/Crud";
export default function P(){ return <CrudPage title="Users" endpoint="/users"
 fields={[{name:"firstName",label:"First name",required:true},{name:"lastName",label:"Last name",required:true},{name:"email",label:"Email",type:"email",required:true},{name:"phone",label:"Phone"},{name:"password",label:"Password (required for new users)",placeholder:"min 8 chars — no default issued"},{name:"rolesText",label:"Roles (comma: EMPLOYEE,AGENT,MANAGER)",omit:false}]}
 transform={(p:any)=>{ const r=String(p.rolesText||"").split(",").map((s:string)=>s.trim().toUpperCase()).filter(Boolean); p.roles=r.length?r:undefined; delete p.rolesText; if(!p.password) delete p.password; return p; }}
 columns={[{key:"email",label:"Email"},{key:"firstName",label:"Name",render:(r:any)=>`${r.firstName} ${r.lastName}`},{key:"roles",label:"Roles",render:(r:any)=>r.userRoles?.map((x:any)=>x.role.name).join(", ")||"—"},{key:"isActive",label:"Active"}]} />; }
