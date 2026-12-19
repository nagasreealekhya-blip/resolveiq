"use client";
import { CrudPage } from "../../../../components/Crud";
const fmtDate = (d: any) => d ? new Date(d).toLocaleDateString() : "—";
export default function P(){ return <div className="space-y-10">
  <CrudPage title="SLA Policies" endpoint="/sla/policies"
    fields={[{name:"name",label:"Name",required:true},{name:"description",label:"Description"},{name:"priority",label:"Priority (blank = default)",type:"select",options:["CRITICAL","HIGH","MEDIUM","LOW"]},{name:"responseMinutes",label:"Response minutes",type:"number",required:true},{name:"resolutionMinutes",label:"Resolution minutes",type:"number",required:true},{name:"businessHoursOnly",label:"Business hours only (Mon–Fri 09–18 server TZ)",type:"checkbox"},{name:"timezone",label:"Timezone label",placeholder:"Asia/Kolkata"}]}
    transform={(p:any)=>{ if(!p.priority) p.priority=null; return p; }}
    columns={[{key:"name",label:"Name"},{key:"priority",label:"Priority"},{key:"responseMinutes",label:"Response (min)"},{key:"resolutionMinutes",label:"Resolution (min)"},{key:"businessHoursOnly",label:"Business hours"}]} />
  <CrudPage title="SLA Holidays" endpoint="/sla/holidays" headingLevel={2}
    fields={[{name:"date",label:"Date",type:"date",required:true},{name:"name",label:"Holiday name",required:true},{name:"region",label:"Region",placeholder:"IN"}]}
    columns={[{key:"date",label:"Date",render:(r:any)=>fmtDate(r.date)},{key:"name",label:"Name"},{key:"region",label:"Region"}]} />
</div>; }
