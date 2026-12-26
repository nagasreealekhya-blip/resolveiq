import { Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from './auth.guard';

@Injectable()
export class RolesGuard extends AuthGuard {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: any) {
    const required = this.reflector.get<string[]>('required_permissions', context.getHandler());
    if (!required) {
      return true;
    }
    const request = context.switchToHttp().getRequest();
    const user = request.user; // assume JWT payload contains user info
    return required.every((perm) => user.permissions?.includes(perm));
  }
}

// Dummy reflector helper (Nest provides this automatically)
export const RequiredPermissions = (...permissions: string[]) => {
  return (target: any, key: string, descriptor: PropertyDescriptor) => {
    Reflect.defineMetadata('required_permissions', permissions, descriptor.value);
  };
};