import { NotificationsService } from '../notifications/notifications.service';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { SAFE_USER_SELECT } from '../common/prisma-selects';
import { hashInviteToken } from '../invitations/invitation-token';
import { AcceptInvitationDto } from './dto/accept-invitation.dto';
import { LoginDto } from './dto/login.dto';
import { RegisterDto } from './dto/register.dto';

const SALT_ROUNDS = 10;

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly notifications: NotificationsService,
  ) {}

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
    });
    if (!user || !user.isActive) {
      throw new UnauthorizedException('Invalid email or password');
    }
    const ok = await bcrypt.compare(dto.password, user.passwordHash);
    if (!ok) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.buildAuthResponse(user.id, user.email, user.role, user.sessionVersion);
  }

  async register(dto: RegisterDto) {
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }
    if (dto.departmentId) {
      throw new BadRequestException('Join a department through an invitation or an admin');
    }
    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          passwordHash,
          fullName: dto.fullName.trim(),
          departmentId: null,
        },
      });
      return this.buildAuthResponse(user.id, user.email, user.role, user.sessionVersion);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  async acceptInvite(dto: AcceptInvitationDto) {
    const invite = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashInviteToken(dto.token) },
    });
    if (!invite || invite.recipientId) {
      throw new BadRequestException('This invitation link is invalid');
    }
    if (invite.acceptedAt) {
      throw new BadRequestException('This invitation has already been accepted');
    }
    if (invite.revokedAt) {
      throw new BadRequestException('This invitation has been revoked');
    }
    if (invite.expiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('This invitation has expired');
    }

    const email = invite.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, SALT_ROUNDS);
    try {
      const user = await this.prisma.$transaction(async (tx) => {
        const created = await tx.user.create({
          data: {
            email,
            passwordHash,
            fullName: dto.fullName.trim(),
            role: invite.role,
            jobTitle: invite.jobTitle,
            departmentId: invite.departmentId,
          },
        });
        const used = await tx.invitation.updateMany({
          where: { id: invite.id, tokenHash: invite.tokenHash, acceptedAt: null, revokedAt: null,
            expiresAt: { gt: new Date() }, recipientId: null },
          data: { acceptedAt: new Date() },
        });
        if (!used.count) throw new BadRequestException('Invitation no longer available');
        if (invite.projectId && invite.projectRole) {
          await tx.projectMember.create({
            data: { projectId: invite.projectId, userId: created.id, role: invite.projectRole },
          });
        }
        return created;
      });
      if (invite.projectId) this.notifications.refreshProjects([invite.invitedById]);
      return this.buildAuthResponse(user.id, user.email, user.role, user.sessionVersion);
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An account with this email already exists');
      }
      throw error;
    }
  }

  async me(userId: string) {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        ...SAFE_USER_SELECT,
        phone: true,
        accent: true,
        mutedEvents: true,
        signIns: true,
        department: { select: { id: true, name: true, code: true } },
        managedDepartments: { select: { id: true, name: true, code: true } },
      },
    });
  }

  private async buildAuthResponse(userId: string, email: string, role: string, sessionVersion: number) {
    const accessToken = await this.jwt.signAsync({
      sub: userId,
      sessionVersion,
      email,
      role,
    });
    // Keep only the five most recent successful authentications, newest first.
    await this.prisma.$executeRaw`
      UPDATE "users"
      SET "signIns" = array_prepend(timezone('UTC', now()), "signIns"[1:4])
      WHERE "id" = ${userId}
    `;
    return { accessToken, user: await this.me(userId) };
  }
}
