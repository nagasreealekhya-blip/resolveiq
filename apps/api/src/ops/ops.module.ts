import { Module } from "@nestjs/common";
import { SrController } from "./service-requests.controller";
import { SlaController } from "./sla.controller";
import { KbController } from "./knowledge-base.controller";
import { ServiceRequestsService } from "./service-requests.service";

@Module({ controllers: [SrController, SlaController, KbController], providers: [ServiceRequestsService] })
export class OpsModule {}
