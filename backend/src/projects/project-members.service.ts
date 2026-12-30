import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, ProjectRole } from '@prisma/client';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { projectAccess } from '../common/project-access';
import { generateInviteToken, hashInviteToken } from '../invitations/invitation-token';
import { MailService } from '../mail/mail.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

export type AssignableRole = Exclude<ProjectRole, 'OWNER'>;
const pending = () => ({ acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } });

@Injectable()
export class ProjectMembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    private readonly mail: MailService,
    private readonly notifications: NotificationsService,
  ) {}

  private async managedProject(id: string, actor: AuthUser) {
    const project = await this.prisma.project.findUnique({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    if (!projectAccess(actor, project).canManage) throw new ForbiddenException('Project management access required');
    return project;
  }

  mine(actor: AuthUser) {
    return this.prisma.invitation.findMany({
      where: { recipientId: actor.id, projectId: { not: null }, ...pending() },
      select: {
        id: true, projectRole: true, expiresAt: true,
        project: { select: { name: true, id: true } },
        invitedBy: { select: { fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async invite(projectId: string, address: string, role: AssignableRole, actor: AuthUser) {
    const project = await this.managedProject(projectId, actor);
    const email = address.trim().toLowerCase();
    const recipient = await this.prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }, select: {
        id: true, isActive: true, role: true,
        memberships: { where: { projectId, removedAt: null } },
      },
    });
    if (recipient && (!recipient.isActive || recipient.role === 'ADMIN' || recipient.id === actor.id || recipient.memberships.length)) {
      throw new BadRequestException('This person already has access or cannot be invited.');
    }
    const token = generateInviteToken();
    const hours = Number(this.config.get('INVITE_EXPIRES_HOURS'));
    const expiresAt = new Date(Date.now() + (hours > 0 && Number.isFinite(hours) ? hours : 48) * 3600000);
    try {
      await this.prisma.$transaction([
        this.prisma.invitation.updateMany({
          where: { projectId, email, acceptedAt: null, revokedAt: null, expiresAt: { lte: new Date() } },
          data: { revokedAt: new Date() },
        }),
        this.prisma.invitation.create({ data: {
          projectId, email, projectRole: role, recipientId: recipient?.id, invitedById: actor.id,
          expiresAt, tokenHash: hashInviteToken(token),
        } }),
      ]);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('An invitation is already pending for this address.');
      }
      throw error;
    }
    if (recipient) this.notifications.refreshProjects([recipient.id]);
    const base = (this.config.get<string>('FRONTEND_URL') || 'http://localhost:5173').replace(/\/+$/, '');
    const inviteUrl = recipient ? base + '/login?projectInvites=1' : base + '/accept-invite?token=' + token;
    const delivery = await this.mail.sendInvitation({
      to: email, inviterName: actor.fullName, role: 'EMPLOYEE', jobTitle: null, departmentName: null,
      projectName: project.name, projectRole: role, existing: !!recipient, inviteUrl, expiresAt,
    });
    return { email, inviteUrl, inApp: !!recipient, emailDelivered: delivery.delivered };
  }

  async respond(id: string, decision: 'accept' | 'decline', actor: AuthUser) {
    const invite = await this.prisma.invitation.findFirst({
      where: { id, recipientId: actor.id, ...pending() },
    });
    if (!invite?.projectId || !invite.projectRole) throw new NotFoundException('Invitation no longer available');
    const { projectId, projectRole: role } = invite;
    const accepted = decision === 'accept';
    await this.prisma.$transaction(async tx => {
      const claim = await tx.invitation.updateMany({
        where: { id, recipientId: actor.id, ...pending() },
        data: accepted ? { acceptedAt: new Date() } : { revokedAt: new Date() },
      });
      if (!claim.count) throw new ConflictException('Invitation already closed');
      if (!accepted) return;
      const current = await tx.projectMember.findUnique({ where: { projectId_userId: { projectId, userId: actor.id } } });
      if (current && !current.removedAt) throw new ConflictException('Already a member');
      await tx.projectMember.upsert({
        where: { projectId_userId: { projectId, userId: actor.id } },
        create: { projectId, userId: actor.id, role }, update: { role, removedAt: null },
      });
    });
    this.notifications.refreshProjects([actor.id, invite.invitedById]);
    return { projectId, accepted };
  }

  async revoke(projectId: string, id: string, actor: AuthUser) {
    await this.managedProject(projectId, actor);
    const invitation = await this.prisma.invitation.findFirst({ where: { id, projectId, ...pending() } });
    if (!invitation) throw new NotFoundException('Invitation no longer available');
    const result = await this.prisma.invitation.updateMany({
      where: { id, projectId, ...pending() }, data: { revokedAt: new Date() },
    });
    if (!result.count) throw new ConflictException('Invitation already closed');
    if (invitation.recipientId) this.notifications.refreshProjects([invitation.recipientId]);
    return { success: true };
  }

  async change(projectId: string, userId: string, role: AssignableRole | null, actor: AuthUser) {
    const project = await this.managedProject(projectId, actor);
    if (userId === actor.id) throw new ForbiddenException('You cannot change your own access');
    await this.prisma.$transaction(async tx => {
      const result = await tx.projectMember.updateMany({
        where: { userId, projectId, role: { not: 'OWNER' }, removedAt: null },
        data: role ? { role } : { removedAt: new Date() },
      });
      if (!result.count) throw new ForbiddenException('Only active, non-owner members can be changed');
      if (!role || role === 'VIEWER') {
        await tx.taskAssignment.deleteMany({ where: { userId, task: { projectId } } });
        await tx.taskEditGrant.deleteMany({ where: { userId, task: { projectId } } });
      }
      if (role !== 'MANAGER') {
        if (!role && project.managerId === userId) await tx.project.update({ where: { id: projectId }, data: { managerId: null } });
        await tx.invitation.updateMany({
          where: { projectId, invitedById: userId, ...pending() }, data: { revokedAt: new Date() },
        });
      }
    });
    this.notifications.refreshProjects([userId]);
    return { success: true };
  }
}
