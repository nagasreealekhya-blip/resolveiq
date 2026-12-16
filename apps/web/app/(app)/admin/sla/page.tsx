"use client";
import { CrudPage } from "../../../../components/Crud";
export default function P(){ return <CrudPage title="SLA Policies" endpoint="/sla/policies"
 fields={[{name:"name",label:"Name",required:true},{name:"description",label:"Description"},{name:"priority",label:"Priority (blank = default)",type:"select",options:["CRITICAL","HIGH","MEDIUM","LOW"]},{name:"responseMinutes",label:"Response minutes",type:"number",required:true},{name:"resolutionMinutes",label:"Resolution minutes",type:"number",required:true},{name:"businessHoursOnly",label:"Business hours only (Mon–Fri 09–18 server TZ)",type:"checkbox"},{name:"timezone",label:"Timezone label",placeholder:"Asia/Kolkata"}]}
 transform={(p:any)=>{ if(!p.priority) p.priority=null; return p; }}
 columns={[{key:"name",label:"Name"},{key:"priority",label:"Priority"},{key:"responseMinutes",label:"Response (min)"},{key:"resolutionMinutes",label:"Resolution (min)"},{key:"businessHoursOnly",label:"Business hours"}]} />; }
