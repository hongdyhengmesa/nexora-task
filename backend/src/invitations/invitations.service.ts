import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, Role } from '@prisma/client';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { CreateInvitationDto } from './dto/create-invitation.dto';
import { generateInviteToken, hashInviteToken } from './invitation-token';

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

const INVITATION_INCLUDE = {
  department: { select: { id: true, name: true, code: true } },
  invitedBy: {
    select: { id: true, fullName: true, email: true, role: true },
  },
} satisfies Prisma.InvitationInclude;

type InvitationWithRelations = Prisma.InvitationGetPayload<{
  include: typeof INVITATION_INCLUDE;
}>;

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
  ) {}

  async create(dto: CreateInvitationDto, actor: AuthUser) {
    const email = dto.email.trim().toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) {
      throw new ConflictException('A user with this email already exists');
    }

    const role = dto.role ?? Role.EMPLOYEE;
    if (role === Role.ADMIN) throw new ForbiddenException('Cannot invite another administrator');
    let departmentId = dto.departmentId ?? null;

    if (actor.role === Role.MANAGER) {
      if (role !== Role.EMPLOYEE) {
        throw new ForbiddenException('Managers can only invite employees');
      }
      const allowed = new Set([
        ...actor.managedDepartmentIds,
        ...(actor.departmentId ? [actor.departmentId] : []),
      ]);
      departmentId =
        departmentId ?? actor.departmentId ?? actor.managedDepartmentIds[0] ?? null;
      if (!departmentId) {
        throw new BadRequestException('Choose a department for the invitation');
      }
      if (!allowed.has(departmentId)) {
        throw new ForbiddenException(
          'You can only invite people into departments you manage',
        );
      }
    }

    if (departmentId) {
      const department = await this.prisma.department.findUnique({
        where: { id: departmentId },
      });
      if (!department) throw new BadRequestException('Department not found');
    }

    const pending = await this.prisma.invitation.findFirst({
      where: {
        email, projectId: null,
        acceptedAt: null,
        revokedAt: null,
        expiresAt: { gt: new Date() },
      },
    });
    if (pending) {
      throw new ConflictException(
        'A pending invitation already exists for this email',
      );
    }

    const token = generateInviteToken();
    const invite = await this.prisma.invitation.create({
      data: {
        email,
        tokenHash: hashInviteToken(token),
        role,
        jobTitle: dto.jobTitle?.trim() || null,
        departmentId,
        invitedById: actor.id,
        expiresAt: this.expiryDate(),
      },
      include: INVITATION_INCLUDE,
    });

    return this.withLink(invite, token);
  }

  async findAll(actor: AuthUser) {
    const invites = await this.prisma.invitation.findMany({
      where: { projectId: null, ...(actor.role === Role.ADMIN ? {} : { invitedById: actor.id }) },
      include: INVITATION_INCLUDE,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return invites.map((invite) => serialize(invite));
  }

  async resend(id: string, actor: AuthUser) {
    const invite = await this.findRaw(id);
    this.assertCanManage(invite, actor);
    if (invite.acceptedAt) {
      throw new BadRequestException('This invitation has already been accepted');
    }
    if (invite.revokedAt) {
      throw new BadRequestException('This invitation has been revoked');
    }

    const token = generateInviteToken();
    const updated = await this.prisma.invitation.update({
      where: { id },
      data: { tokenHash: hashInviteToken(token), expiresAt: this.expiryDate() },
      include: INVITATION_INCLUDE,
    });
    return this.withLink(updated, token);
  }

  async revoke(id: string, actor: AuthUser) {
    const invite = await this.findRaw(id);
    this.assertCanManage(invite, actor);
    if (invite.acceptedAt) {
      throw new BadRequestException('This invitation has already been accepted');
    }
    if (invite.revokedAt) return serialize(invite);

    const updated = await this.prisma.invitation.update({
      where: { id },
      data: { revokedAt: new Date() },
      include: INVITATION_INCLUDE,
    });
    return serialize(updated);
  }

  /** Public: used by the accept page to show who/what the invitation is for. */
  async verify(token: string) {
    const invite = await this.prisma.invitation.findUnique({
      where: { tokenHash: hashInviteToken(token), recipientId: null },
      include: { ...INVITATION_INCLUDE, project: { select: { name: true, id: true } } },
    });
    if (!invite) {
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

    return {
      project: invite.project,
      projectRole: invite.projectRole,
      email: invite.email,
      role: invite.role,
      jobTitle: invite.jobTitle,
      department: invite.department,
      invitedByName: invite.invitedBy.fullName,
      expiresAt: invite.expiresAt,
      status: 'PENDING' as InvitationStatus,
    };
  }

  private async findRaw(id: string) {
    const invite = await this.prisma.invitation.findUnique({
      where: { id, projectId: null },
      include: INVITATION_INCLUDE,
    });
    if (!invite) throw new NotFoundException('Invitation not found');
    return invite;
  }

  private assertCanManage(invite: InvitationWithRelations, actor: AuthUser) {
    if (actor.role !== Role.ADMIN && invite.invitedById !== actor.id) {
      throw new ForbiddenException('You can only manage invitations you sent');
    }
  }

  private async withLink(
    invite: InvitationWithRelations,
    token: string,
  ) {
    const inviteUrl = this.buildInviteUrl(token);
    const delivery = await this.mail.sendInvitation({
      to: invite.email,
      inviterName: invite.invitedBy.fullName,
      role: invite.role,
      jobTitle: invite.jobTitle,
      departmentName: invite.department?.name ?? null,
      inviteUrl,
      expiresAt: invite.expiresAt,
    });

    return {
      ...serialize(invite),
      inviteUrl,
      emailDelivered: delivery.delivered,
      emailMode: delivery.mode,
    };
  }

  private buildInviteUrl(token: string) {
    const base = (
      this.config.get<string>('FRONTEND_URL') || 'http://localhost:5173'
    ).replace(/\/+$/, '');
    return `${base}/accept-invite?token=${token}`;
  }

  private expiryDate() {
    const configured = Number(
      this.config.get<string>('INVITE_EXPIRES_HOURS') || 48,
    );
    const hours = Number.isFinite(configured) && configured > 0 ? configured : 48;
    return new Date(Date.now() + hours * 60 * 60 * 1000);
  }
}

function statusOf(invite: InvitationWithRelations): InvitationStatus {
  if (invite.acceptedAt) return 'ACCEPTED';
  if (invite.revokedAt) return 'REVOKED';
  if (invite.expiresAt.getTime() <= Date.now()) return 'EXPIRED';
  return 'PENDING';
}

function serialize(invite: InvitationWithRelations) {
  const { tokenHash: _tokenHash, ...rest } = invite;
  void _tokenHash;
  return { ...rest, status: statusOf(invite) };
}
