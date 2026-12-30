import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/interfaces/auth-user.interface';

interface JwtPayload {
  sub: string;
  exp: number;
  sessionVersion?: number;
  email: string;
  role: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    config: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: config.get<string>('JWT_SECRET') || 'dev-secret',
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    const user = await this.prisma.user.findUnique({
      where: { id: payload.sub },
      include: { memberships: true, managedDepartments: { select: { id: true } } },
    });
    if (!user || !user.isActive || (payload.sessionVersion ?? 0) !== user.sessionVersion) {
      throw new UnauthorizedException('Account is inactive or missing');
    }
    return {
      id: user.id,
      expiresAt: payload.exp * 1000,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      departmentId: user.departmentId,
      memberships: user.memberships,
      managedDepartmentIds: user.managedDepartments.map((d) => d.id),
    };
  }
}
