import {
  BadRequestException, Body, Controller, Delete, Get, Header, NotFoundException,
  Param, SetMetadata, ParseUUIDPipe, Post, Query, Req,
} from '@nestjs/common';
import { Role } from '@prisma/client';
import { IsOptional, IsIP, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { Request } from 'express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Roles } from '../common/decorators/roles.decorator';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { PrismaService } from '../prisma/prisma.service';
import { client, retentionDays, SecurityService } from './security.service';
import { FactorsService } from './factors.service';

class Password {
  @IsOptional() @IsString() @MaxLength(16) factor?: string;
  @IsString() @MinLength(1) @MaxLength(128) password: string;
}
class Code {
  @IsString() @Matches(/^\d{6}$/) code: string;
}
class Address {
  @IsIP() ip: string;
}

@Controller('security')
export class SecurityController {
  constructor(private db: PrismaService, private security: SecurityService, private factors: FactorsService) {}

  @SetMetadata('allowEnrollment', true)
  @Post('setup')
  @Header('Cache-Control', 'no-store')
  setup(@CurrentUser() user: AuthUser, @Body() body: Password, @Req() req: Request) {
    return this.factors.start(user, body.password, client(req), body.factor);
  }

  @SetMetadata('allowEnrollment', true)
  @Post('confirm')
  @Header('Cache-Control', 'no-store')
  confirm(@CurrentUser() user: AuthUser, @Body() body: Code, @Req() req: Request) {
    return this.factors.confirm(user, body.code, client(req));
  }

  @Get('sessions')
  @Header('Cache-Control', 'no-store')
  async sessions(@CurrentUser() user: AuthUser, @Query('scope') scope?: string) {
    const all = user.role === Role.ADMIN && scope === 'all';
    const list = await this.db.loginSession.findMany({
      where: { userId: all ? undefined : user.id, expiresAt: { gt: new Date() }, revokedAt: null,
        user: { isActive: true } },
      orderBy: { createdAt: 'desc' },
      select: { id: true, device: true, ip: true, createdAt: true, version: true,
        user: { select: { id: true, fullName: true, sessionVersion: true } } },
    });
    return list.filter(s => s.version === s.user.sessionVersion).map(({ user: owner, version, ...s }) =>
      ({ ...s, current: s.id === user.sessionId, name: owner.fullName, userId: owner.id }));
  }

  @SetMetadata('allowEnrollment', true)
  @Post('logout')
  logout(@CurrentUser() user: AuthUser, @Req() req: Request) {
    return this.revoke(user.sessionId!, user, req);
  }

  @Delete('sessions')
  async revokeAll(@CurrentUser() user: AuthUser, @Req() req: Request) {
    await this.db.user.update({ where: { id: user.id }, data: { sessionVersion: { increment: 1 } } });
    await this.security.event(client(req), 'Signed out everywhere', 'normal', user.id);
    return { success: true };
  }

  @Delete('sessions/:id')
  async revoke(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @Req() req: Request) {
    const session = await this.db.loginSession.findFirst({
      where: { id, userId: user.role === Role.ADMIN ? undefined : user.id, revokedAt: null },
    });
    if (!session) throw new NotFoundException('Session no longer available.');
    await this.db.loginSession.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.security.event(client(req), id === user.sessionId ? 'Logout' : 'Session revoked',
      'normal', user.id, session.userId);
    return { success: true };
  }

  @Roles(Role.ADMIN)
  @Get('overview')
  @Header('Cache-Control', 'no-store')
  async overview(@Req() req: Request, @Query('risk') risk?: string, @Query('days') days?: string) {
    const from = new Date(Date.now() - (days === '7' ? 7 : days === '30' ? 30 : 1) * 86400000);
    const createdAt = { gte: from };
    const [events, blocks, totals] = await Promise.all([
      this.db.securityEvent.findMany({ where: { createdAt, risk: risk || undefined },
        take: 100, orderBy: { createdAt: 'desc' }, include: { user: { select: { fullName: true } } } }),
      this.db.ipBlock.findMany({ where: { expiresAt: { gt: new Date() } }, orderBy: { expiresAt: 'desc' } }),
      this.db.securityEvent.groupBy({ by: ['action','risk'], where: { createdAt }, _count: true }),
    ]);
    return { events, blocks, totals, currentIp: client(req).ip, retentionDays };
  }

  @Roles(Role.ADMIN)
  @Post('blocks')
  async block(@CurrentUser() user: AuthUser, @Body() body: Address, @Req() req: Request) {
    const ip = body.ip;
    const c = client(req);
    if (ip === c.ip || !await this.db.securityEvent.findFirst({ where: { ip } })) {
      throw new BadRequestException('Choose another address from the security history.');
    }
    const data = { expiresAt: new Date(Date.now() + 86400000), reason: 'Administrator block' };
    await this.db.ipBlock.upsert({ where: { ip }, create: { ip, ...data }, update: data });
    await this.security.event(c, 'Blocked IP', 'warning', user.id, ip);
    return { success: true };
  }

  @Roles(Role.ADMIN)
  @Post('unblock')
  async unblock(@CurrentUser() user: AuthUser, @Body() body: Address, @Req() req: Request) {
    await this.db.ipBlock.deleteMany({ where: { ip: body.ip } });
    await this.security.event(client(req), 'Unblocked IP', 'normal', user.id, body.ip);
    return { success: true };
  }
}
