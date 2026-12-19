import { Module } from "@nestjs/common";
import { SrController } from "./service-requests.controller";
import { SlaController } from "./sla.controller";
import { SlaService } from "./sla.service";
import { KbController } from "./knowledge-base.controller";
import { KbService } from "./knowledge-base.service";
import { ServiceRequestsService } from "./service-requests.service";
import { ServiceCatalogController } from "./service-catalog.controller";
import { ServiceCatalogService } from "./service-catalog.service";

@Module({ controllers: [SrController, SlaController, KbController, ServiceCatalogController], providers: [ServiceRequestsService, SlaService, KbService, ServiceCatalogService] })
export class OpsModule {}
