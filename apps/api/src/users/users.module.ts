import { Module } from "@nestjs/common";
import { UsersController } from "./users.controller";
import { RolesController } from "./roles.controller";
import { PermsController } from "./permissions.controller";
import { TeamsController } from "./teams.controller";
import { RolePermissionsService } from "./role-permissions.service";

@Module({ controllers: [UsersController, RolesController, PermsController, TeamsController], providers: [RolePermissionsService] })
export class UsersModule {}
