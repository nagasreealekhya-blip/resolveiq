import { Module } from "@nestjs/common";
import { RisksController } from "./risks.controller";
import { AssetsController } from "./assets.controller";
import { InfrastructureController } from "./infrastructure.controller";

@Module({ controllers: [RisksController, AssetsController, InfrastructureController] })
export class DomainModule {}
