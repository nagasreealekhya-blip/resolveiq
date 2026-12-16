"use client";
import { CrudPage } from "../../../../components/Crud";
export default function P(){ return <CrudPage title="Incident Categories" endpoint="/categories"
 fields={[{name:"name",label:"Name",required:true},{name:"description",label:"Description"},{name:"color",label:"Color"}]}
 columns={[{key:"name",label:"Name"},{key:"description",label:"Description"},{key:"count",label:"Incidents",render:(r:any)=>r._count?.incidents||0}]} />; }
