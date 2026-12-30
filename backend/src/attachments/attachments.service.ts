import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ActivityAction } from '@prisma/client';
import { unlink } from 'fs/promises';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { SAFE_USER_SELECT } from '../common/prisma-selects';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { TaskPermissionsService } from '../tasks/task-permissions.service';

@Injectable()
export class AttachmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly perms: TaskPermissionsService,
  ) {}

  private get uploadDir() {
    return join(process.cwd(), process.env.UPLOAD_DIR || './uploads');
  }

  async list(taskId: string, actor: AuthUser) {
    await this.getAccess(taskId, actor, 'view');
    return this.prisma.attachment.findMany({
      where: { taskId },
      include: { uploadedBy: { select: SAFE_USER_SELECT } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async create(taskId: string, file: Express.Multer.File, actor: AuthUser) {
    if (!file) throw new BadRequestException('A file is required');
    await this.getAccess(taskId, actor, 'edit');

    const id = randomUUID();
    const fileUrl = file.buffer ? `/api/attachments/${id}/download` : `/uploads/${file.filename}`;
    const attachment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.attachment.create({
        data: {
          taskId,
          fileName: file.originalname,
          id,
          storedName: file.filename ?? id,
          ...(file.buffer && { content: { create: { bytes: new Uint8Array(file.buffer) } } }),
          fileUrl,
          fileSize: file.size,
          mimeType: file.mimetype,
          uploadedById: actor.id,
        },
        include: { uploadedBy: { select: SAFE_USER_SELECT } },
      });
      await tx.taskActivityLog.create({
        data: {
          taskId,
          actorId: actor.id,
          action: ActivityAction.ATTACHMENT_ADDED,
          metadata: { fileName: file.originalname, attachmentId: created.id },
        },
      });
      return created;
    });
    return attachment;
  }

  async download(id: string, actor: AuthUser) {
    const file = await this.prisma.attachment.findUnique({ where: { id } });
    if (!file) throw new NotFoundException('Attachment not found');
    await this.getAccess(file.taskId, actor, 'view');
    const content = await this.prisma.attachmentContent.findUnique({ where: { attachmentId: id } });
    if (!content) throw new NotFoundException('File not found');
    return Buffer.from(content.bytes);
  }

  async remove(id: string, actor: AuthUser) {
    const attachment = await this.prisma.attachment.findUnique({
      where: { id },
    });
    if (!attachment) throw new NotFoundException('Attachment not found');

    const access = await this.getAccess(attachment.taskId, actor, 'edit');
    const isUploader = attachment.uploadedById === actor.id;
    const isCreator = access.createdById === actor.id;
    const isAdminOrManager =
      actor.role === 'ADMIN' || actor.role === 'MANAGER';
    if (!isUploader && !isCreator && !isAdminOrManager) {
      throw new ForbiddenException(
        'You do not have permission to delete this attachment',
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.attachment.delete({ where: { id } });
      await tx.taskActivityLog.create({
        data: {
          taskId: attachment.taskId,
          actorId: actor.id,
          action: ActivityAction.ATTACHMENT_REMOVED,
          metadata: {
            fileName: attachment.fileName,
            attachmentId: attachment.id,
          },
        },
      });
    });

    if (attachment.fileUrl.startsWith('/uploads/')) await unlink(join(this.uploadDir, attachment.storedName)).catch(() => {
      // File may already be gone; the DB record is the source of truth.
    });

    return { success: true };
  }

  private async getAccess(
    taskId: string,
    actor: AuthUser,
    level: 'view' | 'edit',
  ) {
    const task = await this.prisma.task.findFirst({
      where: { id: taskId, deletedAt: null },
      include: {
        assignments: { select: { userId: true, departmentId: true } },
        editGrants: { select: { userId: true } },
      },
    });
    if (!task) throw new NotFoundException('Task not found');

    const allowed =
      level === 'view'
        ? this.perms.canView(actor, task)
        : this.perms.canEdit(actor, task);
    if (!allowed) {
      throw new ForbiddenException(
        level === 'view'
          ? 'You do not have access to this task'
          : 'You do not have permission to modify this task',
      );
    }
    return task;
  }
}
