import { AuthController } from '../auth/auth.controller';
import { HealthController } from '../health/health.controller';
import { ArgumentsHost, CanActivate, Catch, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { client, SecurityService } from './security.service';
import { AuthUser } from '../common/interfaces/auth-user.interface';

@Injectable()
export class SecurityGuard implements CanActivate {
  constructor(private security: SecurityService, private db: PrismaService) {}

  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>();
    if (context.getClass() === HealthController) return true;
    const c = client(req);
    const block = await this.db.ipBlock.findUnique({ where: { ip: c.ip } });
    if (block && block.expiresAt > new Date()) this.security.deny(block.expiresAt);
    const handler = context.getHandler().name;
    if (req.method === 'POST' && context.getClass() === AuthController) {
      await this.security.limit(c, 'auth:' + c.ip, 60);
      if (handler === 'forgotPassword') {
        await this.security.limit(c, 'mail:' + c.ip, 10);
        if (typeof req.body?.email === 'string') {
          await this.security.limit(c, 'reset:' + req.body.email.toLowerCase(), 5);
        }
      }
      if (handler === 'register') await this.security.limit(c, 'register:' + c.ip, 10);
    }
    return true;
  }
}

@Catch(ForbiddenException)
export class DeniedFilter extends BaseExceptionFilter {
  constructor(private security: SecurityService) { super(); }

  async catch(error: ForbiddenException, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const actor = req.user;
    if (actor) {
      try {
        const c = client(req);
        const { hits } = await this.security.hit('denied:' + actor.id + ':' + c.ip);
        if (hits <= 10) await this.security.event(c, 'Access denied', 'warning', actor.id, req.route?.path);
        if (hits === 10) {
          await this.security.event(c, 'Repeated access denials', 'high', actor.id);
          if (process.env.ADMIN_EMAIL) void this.security.alert(process.env.ADMIN_EMAIL, 'Repeated access denials', c);
        }
      } catch { /* Always preserve the original denial. */ }
    }
    super.catch(error, host);
  }
}
