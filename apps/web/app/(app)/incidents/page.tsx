"use client"; import { Suspense } from "react"; import IncidentList from "../../../components/IncidentList"; import { Spinner } from "../../../components/ui";
export default function P(){ return <Suspense fallback={<Spinner/>}><IncidentList title="Incidents"/></Suspense>; }
