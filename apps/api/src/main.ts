import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { ValidationPipe, Logger } from "@nestjs/common";
import { SwaggerModule } from "@nestjs/swagger";
import { openApiDocument } from "./openapi";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import * as crypto from "crypto";
import { AppModule } from "./app.module";
import { AllExceptionsFilter } from "./common/http";
import { FixedWindowRateLimiter } from "./common/rate-limit";
import { metrics } from "./common/metrics";

async function bootstrap(){
  // Load root .env + apps/api/.env (dotenv-free: rely on shell env / prisma). Simple loader:
  require("fs"); 
  for(const p of [require("path").resolve(__dirname,"../../.env"), require("path").resolve(__dirname,"../../../.env"), require("path").resolve(process.cwd(),".env"), require("path").resolve(process.cwd(),"../../.env")]){
    try{ const txt=require("fs").readFileSync(p,"utf8"); for(const line of txt.split(/\r?\n/)){ const m=line.match(/^([^#=]+)=(.*)$/); if(m&&process.env[m[1].trim()]===undefined) process.env[m[1].trim()]=m[2].trim().replace(/^"|"$/g,""); } }catch{}
  }
  if(!process.env.JWT_SECRET) throw new Error("JWT_SECRET is required (set in .env)");
  if(process.env.NODE_ENV==="production" && process.env.JWT_SECRET.length<32) throw new Error("JWT_SECRET must be >=32 chars in production");
  // MFA is optional; without a valid key enrollment fails closed at request time. Warn early instead of at first use.
  const mfaKey=process.env.MFA_ENCRYPTION_KEY;
  if(!mfaKey) new Logger("MFA").warn("MFA_ENCRYPTION_KEY not set — TOTP enrollment/verification will be unavailable");
  else { const bytes=/^[0-9a-f]{64}$/i.test(mfaKey)?mfaKey.length/2:Buffer.from(mfaKey,"base64").length;
    if(bytes!==32) new Logger("MFA").warn("MFA_ENCRYPTION_KEY must decode to 32 bytes — MFA will be unavailable"); }
  const app=await NestFactory.create(AppModule);
  app.useGlobalFilters(new AllExceptionsFilter());
  app.use(helmet({contentSecurityPolicy:false}));
  app.use(cookieParser());
  // Correlation IDs + structured request logging + Prometheus HTTP metrics (observability)
  const httpLog=new Logger("HTTP");
  app.use((req:any,res:any,next:any)=>{
    req.requestId = req.headers["x-request-id"] || crypto.randomUUID();
    res.setHeader("x-request-id", req.requestId);
    const start=Date.now();
    res.on("finish",()=>{
      const durationMs=Date.now()-start;
      httpLog.log(JSON.stringify({requestId:req.requestId,method:req.method,path:req.originalUrl||req.url,status:res.statusCode,durationMs}));
      // Label by route TEMPLATE (bounded cardinality), never the concrete URL.
      const route = req.route?.path ? `${req.baseUrl||""}${req.route.path}` : "unmatched";
      metrics.counter("http_requests_total","HTTP requests by method, route template and status",{method:req.method,route,status:res.statusCode});
      metrics.observe("http_request_duration_ms","HTTP request duration in milliseconds",durationMs,{method:req.method,route});
      if(res.statusCode>=500) metrics.counter("http_server_errors_total","5xx responses",{route});
    });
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
  // Only trust X-Forwarded-For when explicitly behind a trusted proxy, otherwise req.ip (rate-limit key) is spoofable.
  if(process.env.TRUST_PROXY){ const v=process.env.TRUST_PROXY; app.getHttpAdapter().getInstance().set("trust proxy", v==="true"?1:(/^\d+$/.test(v)?parseInt(v):v)); }
  // Auth rate limiter: fixed window, configurable via RATE_LIMIT_TTL_MS / RATE_LIMIT_MAX.
  // Backed by SharedState: Redis when REDIS_URL is set (multi-instance safe), memory otherwise.
  const limiter=new FixedWindowRateLimiter({windowMs:parseInt(process.env.RATE_LIMIT_TTL_MS||"60000"),max:parseInt(process.env.RATE_LIMIT_MAX||"300")});
  app.use(async (req:any,res:any,next:any)=>{
    if(req.path.startsWith("/api/v1/auth/")){
      try{ if(!(await limiter.check(req.ip||"unknown"))) return res.status(429).json({message:"Too many requests"}); }
      catch{ /* the limiter must never take the API down */ }
    }
    next();
  });
  app.setGlobalPrefix("api/v1");
  app.useGlobalPipes(new ValidationPipe({whitelist:true,transform:true,forbidNonWhitelisted:true}));
  const doc=openApiDocument(app);
  SwaggerModule.setup("api/docs",app,doc);
  const port=parseInt(process.env.PORT||"4000");
  // SIGTERM/SIGINT run onModuleDestroy (Prisma disconnect, scheduler/retention timers) before exit.
  app.enableShutdownHooks();
  await app.listen(port);
  new Logger("ResolveIQ").log(`API http://localhost:${port}/api/v1  Docs http://localhost:${port}/api/docs`);
}
bootstrap().catch(e=>{ console.error(e); process.exit(1); });
