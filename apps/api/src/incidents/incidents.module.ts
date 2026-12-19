import { Module } from "@nestjs/common";
import { IncidentsController } from "./incidents.controller";
import { IncidentsService } from "./incidents.service";
import { CategoriesController } from "./categories.controller";
import { CategoriesService } from "./categories.service";
import { PrioritiesController } from "./priorities.controller";
import { PrioritiesService } from "./priorities.service";

@Module({ controllers: [IncidentsController, CategoriesController, PrioritiesController], providers: [IncidentsService, CategoriesService, PrioritiesService] })
export class IncidentsModule {}
