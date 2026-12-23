import { Controller, Get, Post, Patch, Body, Param, Query, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { AiService } from "./ai.service";
import { Permissions, CurrentUser, JwtUser } from "../common/auth";
import { AiFeedbackDto, AiTextDto } from "../common/dtos";

@ApiTags("ai") @Controller("ai") export class AiController {
  constructor(private ai: AiService) {}
  @Post("classify") @Permissions("ai:use")
  async classify(@Body() dto: AiTextDto, @CurrentUser() u: JwtUser) { await this.ai.assertIncident(u, dto.incidentId); return this.ai.classify(dto.text || dto.description || "", u.sub, dto.incidentId); }
  @Post("recommendations") @Permissions("ai:use")
  async recs(@Body() dto: AiTextDto, @CurrentUser() u: JwtUser) { await this.ai.assertIncident(u, dto.incidentId); return this.ai.recommendations(dto.text || dto.description || "", u.sub, dto.incidentId); }
  @Post("summarize") @Permissions("ai:use")
  summarize(@Body() dto: AiTextDto, @CurrentUser() u: JwtUser) { return this.ai.summarizeIncident(dto, u); }
  @Post("chat") @Permissions("ai:use")
  async chat(@Body() dto: AiTextDto, @CurrentUser() u: JwtUser) { await this.ai.assertIncident(u, dto.incidentId); return this.ai.chat(u.sub, dto.message || "", dto.incidentId); }
  @Get("similar") @Permissions("ai:use")
  async similar(@Query() q: any, @CurrentUser() u: JwtUser) { await this.ai.assertIncident(u, q.incidentId); return this.ai.similar(q.text || "", q.incidentId); }
  @Post("route") @Permissions("ai:use")
  route(@Body() dto: AiTextDto) { return this.ai.route(dto.text || dto.description || ""); }
  @Get("evaluation") @Permissions("ai:use", "analytics:read")
  evaluation() { return this.ai.evaluation(); }
  @Get("trends") @Permissions("analytics:read")
  trends() { return this.ai.trends(); }
  @Get("predictions") @Permissions("ai:use")
  preds(@Query() q: any, @CurrentUser() u: JwtUser) { return this.ai.predictions(q, u); }
  @Patch("predictions/:id/feedback") @Permissions("ai:use")
  feedback(@Param("id") id: string, @Body() dto: AiFeedbackDto, @CurrentUser() u: JwtUser, @Req() req: any) { return this.ai.feedback(id, dto, u, req); }
  @Get("risk") @Permissions("ai:use", "analytics:read")
  risk(@CurrentUser() u: JwtUser) { return this.ai.risk(u); }
  @Get("health") @Permissions("ai:use")
  async health() {
    try { const r = await fetch((process.env.OLLAMA_URL || "http://localhost:11434") + "/api/tags"); return { ollama: r.ok, model: process.env.OLLAMA_MODEL || "qwen3.5:9b" }; }
    catch { return { ollama: false, model: process.env.OLLAMA_MODEL || "qwen3.5:9b", fallback: "heuristic classifier active" }; }
  }
}
