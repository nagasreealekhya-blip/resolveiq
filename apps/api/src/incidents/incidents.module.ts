import { Module } from "@nestjs/common";
import { IncidentsController } from "./incidents.controller";
import { CategoriesController } from "./categories.controller";
import { PrioritiesController } from "./priorities.controller";

@Module({ controllers: [IncidentsController, CategoriesController, PrioritiesController] })
export class IncidentsModule {}
