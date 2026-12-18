import { Module } from "@nestjs/common";
import { IncidentsController } from "./incidents.controller";
import { IncidentsService } from "./incidents.service";
import { CategoriesController } from "./categories.controller";
import { PrioritiesController } from "./priorities.controller";

@Module({ controllers: [IncidentsController, CategoriesController, PrioritiesController], providers: [IncidentsService] })
export class IncidentsModule {}
