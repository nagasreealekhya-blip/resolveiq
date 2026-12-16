"use client";
import { CrudPage } from "../../../../components/Crud"; import { useQuery } from "@tanstack/react-query"; import { api } from "../../../../lib/api";
export default function P(){ return <CrudPage title="Teams" endpoint="/teams"
 fields={[{name:"name",label:"Name",required:true},{name:"description",label:"Description"}]}
 columns={[{key:"name",label:"Name"},{key:"description",label:"Description"},{key:"manager",label:"Manager",render:(r:any)=>r.manager?`${r.manager.firstName} ${r.manager.lastName}`:"—"},{key:"members",label:"Members",render:(r:any)=>r.members?.length||0}]} />; }
