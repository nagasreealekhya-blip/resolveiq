"use client";
import "./globals.css";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import { ToastProvider } from "../components/ui";
export default function RootLayout({children}:any){
  const [qc]=useState(()=>new QueryClient({defaultOptions:{queries:{retry:1}}}));
  return <html lang="en"><body><QueryClientProvider client={qc}><ToastProvider>{children}</ToastProvider></QueryClientProvider></body></html>;
}
