import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ValidationPipe, Logger } from "@nestjs/common";
import { SwaggerModule, DocumentBuilder } from "@nestjs/swagger";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import * as crypto from "crypto";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/http";

async function bootstrap(){
  // Load root .env + apps/api/.env (dotenv-free: rely on shell env / prisma). Simple loader:
  require("fs"); 
  for(const p of [require("path").resolve(__dirname,"../../.env"), require("path").resolve(__dirname,"../../../.env"), require("path").resolve(process.cwd(),".env"), require("path").resolve(process.cwd(),"../../.env")]){
    try{ const txt=require("fs").readFileSync(p,"utf8"); for(const line of txt.split(/\r?\n/)){ const m=line.match(/^([^#=]+)=(.*)$/); if(m&&process.env[m[1].trim()]===undefined) process.env[m[1].trim()]=m[2].trim().replace(/^"|"$/g,""); } }catch{}
  }
  if(!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required (set in .env)");
  if(process.env.NODE_ENV==="production" && process.env.JWT_SECRET.length<32) throw new Error("JWT_SECRET must be >=32 chars in production");
  const app=await NestFactory.create(AppModule);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.use(helmet({contentSecurityPolicy:false}));
  app.use(cookieParser());
  // Correlation IDs + structured request logging (observability)
  const httpLog=new Logger("HTTP");
  app.use((req:any,res:any,next:any)=>{
    req.requestId = req.headers["x-request-id"] || crypto.randomUUID();
    res.setHeader("x-request-id", req.requestId);
    const start=Date.now();
    res.on("finish",()=>{ httpLog.log(JSON.stringify({requestId:req.requestId,method:req.method,path:req.originalUrl||req.url,status:res.statusCode,durationMs:Date.now()-start})); });
    next();
  });
  // CSRF defense-in-depth: cookie-authenticated mutating requests with a cross-origin Origin header are rejected.
  // (SameSite=Lax cookies are the primary control; non-browser clients without Origin are unaffected.)
  const webOrigin=process.env.WEB_ORIGIN||"http://localhost:3000";
  app.use((req:any,res:any,next:any)=>{
    if(!["GET","HEAD","OPTIONS"].includes(req.method) && req.cookies?.access_token){
      const origin=req.headers.origin;
      if(origin && origin!==webOrigin) return res.status(403).json({message:"Cross-origin request rejected"});
    }
    next();
  });
  app.enableCors({origin:process.env.WEB_ORIGIN||"http://localhost:3000",credentials:true});
  // simple in-memory rate limiter
  const hits=new Map<string,{n:number,t:number}>();
  app.use((req:any,res:any,next:any)=>{
    if(req.path.startsWith("/api/v1/auth/")){ const k=req.ip; const now=Date.now(); const e=hits.get(k)||{n:0,t:now}; if(now-e.t>60000){e.n=0;e.t=now;} e.n++; hits.set(k,e); if(e.n>300) return res.status(429).json({message:"Too many requests"}); }
    next();
  });
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(new ValidationPipe({whitelist:true,transform:true,forbidNonWhitelisted:false}));
  const doc=SwaggerModule.createDocument(app,new DocumentBuilder().setTitle("ResolveIQ API").setDescription("AI-powered ITSM platform API").setVersion("1.0").addCookieAuth("access_token").build());
  SwaggerModule.setup("api/docs",app,doc);
  const port=parseInt(process.env.PORT||"4000");
  await app.listen(port);
  new Logger("ResolveIQ").log(`API http://localhost:${port}/api/v1  Docs http://localhost:${port}/api/docs`);
}
bootstrap().catch(e=>{ console.error(e); process.exit(1); });
