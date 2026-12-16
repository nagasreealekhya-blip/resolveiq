"use client";
import { CrudPage } from "../../../../components/Crud";
export default function P(){ return <CrudPage title="Permissions" endpoint="/permissions"
 fields={[{name:"code",label:"Code (resource:action)",required:true},{name:"description",label:"Description"},{name:"resource",label:"Resource"}]}
 columns={[{key:"code",label:"Code"},{key:"description",label:"Description"},{key:"resource",label:"Resource"}]} />; }
