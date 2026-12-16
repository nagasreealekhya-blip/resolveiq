"use client";
import { CrudPage } from "../../../../components/Crud";
export default function P(){ return <CrudPage title="Priorities" endpoint="/priorities"
 fields={[{name:"name",label:"Name",required:true},{name:"level",label:"Level",type:"number",required:true},{name:"responseMinutes",label:"Response minutes",type:"number"},{name:"resolutionMinutes",label:"Resolution minutes",type:"number"}]}
 columns={[{key:"name",label:"Name"},{key:"level",label:"Level"},{key:"responseMinutes",label:"Response (min)"},{key:"resolutionMinutes",label:"Resolution (min)"}]} />; }
