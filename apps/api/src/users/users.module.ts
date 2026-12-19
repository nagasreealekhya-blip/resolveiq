import { Module } from "@nestjs/common";
import { UsersController } from "./users.controller";
import { RolesController } from "./roles.controller";
import { PermsController } from "./permissions.controller";
import { TeamsController } from "./teams.controller";
import { RolePermissionsService } from "./role-permissions.service";
import { UsersService } from "./users.service";
import { TeamsService } from "./teams.service";
import { RolesService } from "./roles.service";
import { PermissionsService } from "./permissions.service";

@Module({ controllers: [UsersController, RolesController, PermsController, TeamsController], providers: [RolePermissionsService, UsersService, TeamsService, RolesService, PermissionsService] })
export class UsersModule {}
