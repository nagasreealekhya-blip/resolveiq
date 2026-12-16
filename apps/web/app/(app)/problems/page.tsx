"use client";
import { CrudPage } from "../../../components/Crud"; import { Badge } from "../../../components/ui";
export default function P(){ return <CrudPage title="Problems" endpoint="/problems"
 fields={[{name:"title",label:"Title",required:true},{name:"description",label:"Description",type:"textarea",required:true},{name:"rootCause",label:"Root cause",type:"textarea"},{name:"workaround",label:"Workaround",type:"textarea"},{name:"permanentSolution",label:"Permanent solution",type:"textarea"},{name:"status",label:"Status",type:"select",options:["OPEN","IN_PROGRESS","RESOLVED","CLOSED"]},{name:"isKnownError",label:"Known error",type:"checkbox"}]}
 columns={[{key:"title",label:"Title"},{key:"status",label:"Status",render:(r:any)=><Badge value={r.status}/>},{key:"isKnownError",label:"Known error"},{key:"_c",label:"Linked incidents",render:(r:any)=>r._count?.incidents||0}]} />; }
