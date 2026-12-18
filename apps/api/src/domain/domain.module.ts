import { Module } from "@nestjs/common";
import { RisksController } from "./risks.controller";
import { RisksService } from "./risks.service";
import { AssetsController } from "./assets.controller";
import { AssetsService } from "./assets.service";
import { InfrastructureController } from "./infrastructure.controller";

@Module({ controllers: [RisksController, AssetsController, InfrastructureController], providers: [RisksService, AssetsService] })
export class DomainModule {}
