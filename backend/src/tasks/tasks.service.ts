import { membership, manages } from '../common/project-access';
import { ProjectRole } from '@prisma/client';
import { taskVisibility } from '../common/task-visibility';
import { CommentReceiptDto } from './dto/comment-receipt.dto';
import { departmentScope } from '../common/department-scope';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ActivityAction,
  AssignmentType,
  NotificationType,
  Prisma,
  Role,
  TaskStatus,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEPARTMENT_BRIEF_SELECT,
  PROJECT_BRIEF_SELECT,
  SAFE_USER_SELECT,
} from '../common/prisma-selects';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { TaskPermissionsService } from './task-permissions.service';
import { NotificationsService } from '../notifications/notifications.service';
import { chatFileData } from './chat-file';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { QueryTasksDto } from './dto/query-tasks.dto';
import { AssignTaskDto } from './dto/assign-task.dto';

export const TASK_LIST_INCLUDE = {
  category: true,
  department: { select: DEPARTMENT_BRIEF_SELECT },
  project: { select: PROJECT_BRIEF_SELECT },
  createdBy: { select: SAFE_USER_SELECT },
  assignments: {
    include: {
      user: { select: SAFE_USER_SELECT },
      department: { select: DEPARTMENT_BRIEF_SELECT },
    },
  },
  // Needed to evaluate edit grants for the caller; stripped before returning.
  editGrants: { select: { userId: true } },
  _count: { select: { comments: true, attachments: true } },
} satisfies Prisma.TaskInclude;

// Keep binary content out of task details, chat history and live updates.
const CHAT_PERSON = { id: true, fullName: true } as const;
const COMMENT_INCLUDE = {
  mentions: { select: CHAT_PERSON },
  helper: { select: CHAT_PERSON },
  reactions: { select: { emoji: true, user: { select: CHAT_PERSON } } },
  author: { select: SAFE_USER_SELECT },
  file: { select: { fileName: true, fileSize: true, mimeType: true } },
} satisfies Prisma.TaskCommentInclude;

export const TASK_DETAIL_INCLUDE = {
  category: true,
  department: { select: DEPARTMENT_BRIEF_SELECT },
  project: { select: PROJECT_BRIEF_SELECT },
  createdBy: { select: SAFE_USER_SELECT },
  assignments: {
    include: {
      user: { select: SAFE_USER_SELECT },
      department: { select: DEPARTMENT_BRIEF_SELECT },
      assignedBy: { select: SAFE_USER_SELECT },
    },
  },
  editGrants: {
    include: {
      user: { select: SAFE_USER_SELECT },
      grantedBy: { select: SAFE_USER_SELECT },
    },
  },
  attachments: {
    include: { uploadedBy: { select: SAFE_USER_SELECT } },
    orderBy: { createdAt: 'desc' },
  },
  comments: {
    include: COMMENT_INCLUDE,
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  },
  activityLogs: {
    include: { actor: { select: SAFE_USER_SELECT } },
    orderBy: { createdAt: 'desc' },
  },
  _count: { select: { comments: true, attachments: true } },
} satisfies Prisma.TaskInclude;

type AssignmentRow = {
  type: AssignmentType;
  userId: string | null;
  departmentId: string | null;
  isPrimary: boolean;
  assignedById: string;
};

const CLOSED_STATUSES: TaskStatus[] = [
  TaskStatus.COMPLETED,
  TaskStatus.CANCELLED,
];

const STATUS_LABELS: Record<TaskStatus, string> = {
  [TaskStatus.TODO]: 'To do',
  [TaskStatus.IN_PROGRESS]: 'In progress',
  [TaskStatus.IN_REVIEW]: 'In review',
  [TaskStatus.BLOCKED]: 'Blocked',
  [TaskStatus.COMPLETED]: 'Completed',
  [TaskStatus.CANCELLED]: 'Cancelled',
};

@Injectable()
export class TasksService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly perms: TaskPermissionsService,
    private readonly notifications: NotificationsService,
  ) {}

  // -------------------------------------------------------------------------
  // CRUD
  // -------------------------------------------------------------------------

  async create(dto: CreateTaskDto, actor: AuthUser) {
    const role = membership(actor, dto.projectId);
    if (role === 'REMOVED' || role === 'VIEWER' || (actor.role === Role.EMPLOYEE && !role)) {
      throw new ForbiddenException('You cannot create tasks here');
    }
    if (role === 'MEMBER') {
      if (dto.assigneeIds?.some(id => id !== actor.id) || dto.departmentIds?.length) {
        throw new ForbiddenException('Members can only create tasks for themselves');
      }
      dto.assigneeIds = [actor.id];
    }
    const assigneeIds = [...new Set(dto.assigneeIds ?? [])];
    const departmentIds = [...new Set(dto.departmentIds ?? [])];
    if (dto.status && !['TODO', 'IN_PROGRESS', 'BLOCKED'].includes(dto.status)) {
      throw new BadRequestException('New tasks must start as to do, in progress or blocked');
    }
    this.assertDateOrder(dto.startDate, dto.dueDate);
    const { projectDepartmentId } = await this.assertRelations(actor, {
      categoryId: dto.categoryId,
      owningDepartmentId: dto.departmentId,
      projectId: dto.projectId,
      assigneeIds,
      departmentIds,
    });

    const rows = this.buildAssignmentRows(
      assigneeIds,
      departmentIds,
      dto.primaryAssigneeId,
      actor.id,
    );
    const owningDepartmentId =
      dto.departmentId ??
      projectDepartmentId ??
      departmentIds[0] ??
      actor.departmentId ??
      null;

    const taskId = await this.prisma.$transaction(async (tx) => {
      const task = await tx.task.create({
        data: {
          title: dto.title,
          description: dto.description ?? null,
          priority: dto.priority ?? undefined,
          status: dto.status ?? undefined,
          completedAt:
            dto.status === TaskStatus.COMPLETED ? new Date() : null,
          startDate: dto.startDate ? new Date(dto.startDate) : null,
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
          categoryId: dto.categoryId ?? null,
          departmentId: owningDepartmentId,
          projectId: dto.projectId ?? null,
          createdById: actor.id,
        },
      });
      for (const row of rows) {
        await tx.taskAssignment.create({ data: { taskId: task.id, ...row } });
      }
      await this.log(tx, task.id, actor.id, ActivityAction.CREATED, {
        title: task.title,
      });
      return task.id;
    });

    await this.notifications.notify({
      type: NotificationType.ASSIGNED,
      taskId,
      taskTitle: dto.title,
      actorId: actor.id,
      actorName: actor.fullName,
      userIds: assigneeIds,
      departmentIds,
    });

    return this.findOne(taskId, actor);
  }

  async findAll(query: QueryTasksDto, actor: AuthUser) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const where = this.buildWhere(query, actor);
    const orderBy = {
      [query.sortBy ?? 'createdAt']: query.sortOrder ?? 'desc',
    } as Prisma.TaskOrderByWithRelationInput;

    const [total, data] = await Promise.all([
      this.prisma.task.count({ where }),
      this.prisma.task.findMany({
        where,
        include: TASK_LIST_INCLUDE,
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    return {
      // The board uses this snapshot to decide which cards are draggable.
      data: data.map(({ editGrants, ...task }) => ({
        ...task,
        permissions: this.perms.snapshot(actor, {
          status: task.status,
          projectId: task.projectId,
          createdById: task.createdById,
          departmentId: task.departmentId,
          assignments: task.assignments,
          editGrants,
        }),
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findOne(id: string, actor: AuthUser) {
    const task = await this.prisma.task.findFirst({
      where: { id, deletedAt: null },
      include: TASK_DETAIL_INCLUDE,
    });
    if (!task) throw new NotFoundException('Task not found');
    if (!this.perms.canView(actor, task)) {
      throw new ForbiddenException('You do not have access to this task');
    }
    return { ...task, permissions: this.perms.snapshot(actor, task) };
  }

  async update(id: string, dto: UpdateTaskDto, actor: AuthUser) {
    const access = await this.findAccessTask(id);
    if (!this.perms.canEdit(actor, access)) {
      throw new ForbiddenException('You do not have permission to edit this task');
    }

    const current = await this.prisma.task.findUniqueOrThrow({ where: { id } });
    const startDate =
      dto.startDate !== undefined ? dto.startDate : current.startDate;
    const dueDate = dto.dueDate !== undefined ? dto.dueDate : current.dueDate;
    this.assertDateOrder(startDate, dueDate);

    const assigneeIds = dto.assigneeIds
      ? [...new Set(dto.assigneeIds)]
      : undefined;
    const departmentIds = dto.departmentIds
      ? [...new Set(dto.departmentIds)]
      : undefined;

    const changesAssignments =
      assigneeIds !== undefined ||
      departmentIds !== undefined ||
      dto.primaryAssigneeId !== undefined ||
      dto.departmentId !== undefined || dto.projectId !== undefined;
    if (changesAssignments && !this.perms.canAssign(actor, access)) {
      throw new ForbiddenException(
        'You do not have permission to change ownership or assignments',
      );
    }

    const finalProjectId =
      dto.projectId !== undefined ? dto.projectId : current.projectId;
    if (finalProjectId !== current.projectId) {
      const destination = membership(actor, finalProjectId);
      if (actor.role === Role.EMPLOYEE || (destination && !manages(destination)) ||
        (actor.role === Role.MANAGER && current.departmentId && !departmentScope(actor)?.includes(current.departmentId))) {
        throw new ForbiddenException('You cannot transfer this task');
      }
    }
    if (finalProjectId && dto.departmentId === null) throw new BadRequestException('A project requires its department');
    const { projectDepartmentId } = await this.assertRelations(actor, {
      categoryId: dto.categoryId,
      owningDepartmentId: dto.departmentId,
      projectId: finalProjectId,
      assigneeIds,
      departmentIds,
    });

    let rows: AssignmentRow[] = [];
    if (assigneeIds !== undefined || departmentIds !== undefined) {
      rows = this.buildAssignmentRows(
        assigneeIds ?? [],
        departmentIds ?? [],
        dto.primaryAssigneeId,
        actor.id,
      );
    }

    const data: Prisma.TaskUpdateInput = {};
    if (dto.title !== undefined) data.title = dto.title;
    if (dto.description !== undefined) data.description = dto.description;
    if (dto.priority !== undefined) data.priority = dto.priority;
    if (dto.status !== undefined && dto.status !== current.status) {
      throw new ForbiddenException('Use the task status action to change workflow state');
    }
    if (dto.startDate !== undefined) {
      data.startDate = dto.startDate ? new Date(dto.startDate) : null;
    }
    if (dto.dueDate !== undefined) {
      data.dueDate = dto.dueDate ? new Date(dto.dueDate) : null;
    }
    if (dto.categoryId !== undefined) {
      data.category = dto.categoryId
        ? { connect: { id: dto.categoryId } }
        : { disconnect: true };
    }
    if (dto.departmentId !== undefined) {
      data.department = dto.departmentId
        ? { connect: { id: dto.departmentId } }
        : { disconnect: true };
    }
    if (dto.projectId !== undefined) {
      data.project = dto.projectId
        ? { connect: { id: dto.projectId } }
        : { disconnect: true };
    }
    // Keep the owning department aligned with the project.
    if (projectDepartmentId && dto.departmentId === undefined) {
      data.department = { connect: { id: projectDepartmentId } };
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.task.update({ where: { id }, data });

      if (assigneeIds !== undefined || departmentIds !== undefined) {
        await tx.taskAssignment.deleteMany({ where: { taskId: id } });
        for (const row of rows) {
          const previous = access.assignments.find(a =>
            a.userId === row.userId && a.departmentId === row.departmentId);
          await tx.taskAssignment.create({ data: {
            taskId: id, ...row,
            assignedById: previous?.assignedById ?? actor.id,
            assignedAt: previous?.assignedAt,
          } });
        }
        await this.log(tx, id, actor.id, ActivityAction.ASSIGNED, {
          replaced: true,
          assignees: (assigneeIds ?? []).length + (departmentIds ?? []).length,
        });
      } else if (dto.primaryAssigneeId !== undefined) {
        await this.updatePrimaryAssignee(tx, id, dto.primaryAssigneeId);
      }

      await this.log(tx, id, actor.id, ActivityAction.UPDATED, {
        fields: Object.keys(dto),
      });
    });

    const addedUsers = assigneeIds?.filter(uid => !access.assignments.some(a => a.userId === uid));
    const addedDepartments = departmentIds?.filter(did => !access.assignments.some(a => a.departmentId === did));
    if (addedUsers?.length || addedDepartments?.length) {
      await this.notifications.notify({
        type: NotificationType.ASSIGNED,
        taskId: id,
        taskTitle: dto.title ?? access.title,
        actorId: actor.id,
        actorName: actor.fullName,
        userIds: addedUsers,
        departmentIds: addedDepartments,
      });
    }
    return this.findOne(id, actor);
  }

  async remove(id: string, actor: AuthUser) {
    const access = await this.findAccessTask(id);
    if (!this.perms.canDelete(actor, access)) {
      throw new ForbiddenException(
        'You do not have permission to delete this task',
      );
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.task.update({
        where: { id },
        data: { deletedAt: new Date() },
      });
      await this.log(tx, id, actor.id, ActivityAction.DELETED);
    });
    return { success: true };
  }

  async changeStatus(id: string, status: TaskStatus, actor: AuthUser, feedback?: string) {
    const access = await this.findAccessTask(id);
    if (!this.perms.allowedStatuses(actor, access).includes(status)) {
      throw new ForbiddenException('This status change is not available for this task');
    }
    const returned = access.status === TaskStatus.IN_REVIEW && status === TaskStatus.IN_PROGRESS;
    const reason = feedback?.trim();
    if (returned && !reason) throw new BadRequestException('Describe the changes needed');
    if (!returned && reason) throw new BadRequestException('Feedback is for change requests only');

    await this.prisma.$transaction(async tx => {
      const result = await tx.task.updateMany({
        where: { id, deletedAt: null, status: access.status, updatedAt: access.updatedAt },
        data: { status, completedAt: status === TaskStatus.COMPLETED ? new Date() : null },
      });
      if (!result.count) throw new ConflictException('Task changed. Refresh before continuing.');
      if (returned) {
        const note = await tx.taskComment.create({
          data: { taskId: id, authorId: actor.id, body: 'Changes requested: ' + reason },
        });
        await this.log(tx, id, actor.id, ActivityAction.COMMENTED, { commentId: note.id });
      }
      await this.log(tx, id, actor.id, ActivityAction.STATUS_CHANGED, {
        from: access.status, to: status, ...(returned && { feedback: reason }),
      });
    });

    const allowed = await this.refreshViewers(access, access.assignments.map(a => a.assignedById));
    const departments = this.collectDepartmentIds(access.assignments);
    const ids = access.departmentId ? [...departments, access.departmentId] : departments;
    const reviewers = status === TaskStatus.IN_REVIEW
      ? await this.prisma.user.findMany({
          where: { OR: [
            { role: Role.MANAGER, OR: [
              { departmentId: { in: ids } }, { managedDepartments: { some: { id: { in: ids } } } },
            ] },
            ...(access.projectId ? [{ memberships: { some: {
              projectId: access.projectId, removedAt: null, role: { in: [ProjectRole.OWNER, ProjectRole.MANAGER] },
            } } }] : []),
          ] },
          select: { id: true },
        }) : [];
    await this.notifications.notify({
      type: NotificationType.STATUS_CHANGED,
      taskId: id,
      taskTitle: access.title,
      actorId: actor.id,
      actorName: actor.fullName,
      userIds: [
        access.createdById,
        ...access.assignments.map(a => a.assignedById).filter(uid => allowed.has(uid)),
        ...reviewers.map(r => r.id),
        ...this.collectUserIds(access.assignments),
        ...access.editGrants.map(g => g.userId),
      ],
      departmentIds: departments,
      detail: returned ? 'Changes requested' : STATUS_LABELS[status],
    });
    return this.findOne(id, actor);
  }

  // -------------------------------------------------------------------------
  // Assignments
  // -------------------------------------------------------------------------

  async assign(id: string, dto: AssignTaskDto, actor: AuthUser) {
    const access = await this.findAccessTask(id);
    if (!this.perms.canAssign(actor, access)) {
      throw new ForbiddenException(
        'You do not have permission to assign this task',
      );
    }
    const assigneeIds = [...new Set(dto.assigneeIds ?? [])];
    const departmentIds = [...new Set(dto.departmentIds ?? [])];
    await this.assertRelations(actor, { assigneeIds, departmentIds, projectId: access.projectId });

    const rows = this.buildAssignmentRows(
      assigneeIds,
      departmentIds,
      dto.primaryAssigneeId,
      actor.id,
    );

    await this.prisma.$transaction(async (tx) => {
      if (dto.replace) {
        await tx.taskAssignment.deleteMany({ where: { taskId: id } });
      }
      for (const row of rows) {
        const existing = await tx.taskAssignment.findFirst({
          where: {
            taskId: id,
            ...(row.userId
              ? { userId: row.userId }
              : { departmentId: row.departmentId }),
          },
        });
        if (!existing) {
          await tx.taskAssignment.create({ data: { taskId: id, ...row } });
        }
      }
      if (dto.primaryAssigneeId !== undefined) {
        await this.updatePrimaryAssignee(tx, id, dto.primaryAssigneeId);
      }
      await this.log(tx, id, actor.id, ActivityAction.ASSIGNED, {
        users: assigneeIds.length,
        departments: departmentIds.length,
        replaced: !!dto.replace,
      });
    });

    await this.notifications.notify({
      type: NotificationType.ASSIGNED,
      taskId: id,
      taskTitle: access.title,
      actorId: actor.id,
      actorName: actor.fullName,
      userIds: assigneeIds,
      departmentIds,
    });

    return this.findOne(id, actor);
  }

  async removeAssignment(id: string, assignmentId: string, actor: AuthUser) {
    const access = await this.findAccessTask(id);
    if (!this.perms.canAssign(actor, access)) {
      throw new ForbiddenException(
        'You do not have permission to change assignments',
      );
    }
    const assignment = await this.prisma.taskAssignment.findUnique({
      where: { id: assignmentId },
    });
    if (!assignment || assignment.taskId !== id) {
      throw new NotFoundException('Assignment not found');
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.taskAssignment.delete({ where: { id: assignmentId } });
      await this.log(tx, id, actor.id, ActivityAction.UNASSIGNED, {
        userId: assignment.userId,
        departmentId: assignment.departmentId,
      });
    });
    return { success: true };
  }

  // -------------------------------------------------------------------------
  // Edit grants
  // -------------------------------------------------------------------------

  async addEditGrant(id: string, userId: string, actor: AuthUser) {
    const access = await this.findAccessTask(id);
    if (!this.perms.canManageGrants(actor, access)) {
      throw new ForbiddenException(
        'You do not have permission to grant edit access',
      );
    }
    if (access.projectId) await this.assertRelations(actor, { projectId: access.projectId, assigneeIds: [userId] });
    const target = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!target) throw new BadRequestException('User not found');

    const scope = departmentScope(actor);
    if (!access.projectId && scope && (!target.departmentId || !scope.includes(target.departmentId))) {
      throw new ForbiddenException('Only team members can receive edit access');
    }
    await this.prisma.taskEditGrant.upsert({
      where: { taskId_userId: { taskId: id, userId } },
      create: { taskId: id, userId, grantedById: actor.id },
      update: {},
    });
    await this.log(this.prisma, id, actor.id, ActivityAction.EDIT_GRANTED, {
      userId,
    });

    await this.notifications.notify({
      type: NotificationType.EDIT_GRANTED,
      taskId: id,
      taskTitle: access.title,
      actorId: actor.id,
      actorName: actor.fullName,
      userIds: [userId],
    });

    return this.listEditGrants(id);
  }

  async removeEditGrant(id: string, userId: string, actor: AuthUser) {
    const access = await this.findAccessTask(id);
    if (!this.perms.canManageGrants(actor, access)) {
      throw new ForbiddenException(
        'You do not have permission to revoke edit access',
      );
    }
    const grant = await this.prisma.taskEditGrant.findUnique({
      where: { taskId_userId: { taskId: id, userId } },
    });
    if (!grant) throw new NotFoundException('Edit grant not found');
    await this.prisma.$transaction(async (tx) => {
      await tx.taskEditGrant.delete({
        where: { taskId_userId: { taskId: id, userId } },
      });
      await this.log(tx, id, actor.id, ActivityAction.EDIT_REVOKED, { userId });
    });
    return { success: true };
  }

  private listEditGrants(id: string) {
    return this.prisma.taskEditGrant.findMany({
      where: { taskId: id },
      include: { user: { select: SAFE_USER_SELECT } },
    });
  }

  // -------------------------------------------------------------------------
  // Comments & activity
  // -------------------------------------------------------------------------

  async chatFile(id: string, commentId: string, actor: AuthUser) {
    await this.chatAccess(id, actor);
    const file = await this.prisma.taskCommentFile.findFirst({
      where: { commentId, comment: { taskId: id } },
    });
    if (!file) throw new NotFoundException('Message file not found');
    return file;
  }

  async inbox(actor: AuthUser) {
    const visible = { ...taskVisibility(actor), deletedAt: null };
    const unread = {
      authorId: { not: actor.id },
      receipts: { none: { userId: actor.id, seenAt: { not: null } } },
    };
    const [chats, requests] = await this.prisma.$transaction([
      this.prisma.task.findMany({
        where: { ...visible, comments: { some: {} } },
        select: {
          id: true, title: true,
          _count: { select: { comments: { where: unread } } },
          comments: {
            where: unread, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }], take: 1,
            select: { id: true },
          },
        },
        orderBy: { title: 'asc' },
      }),
      this.prisma.taskComment.findMany({
        where: { task: visible, helperId: { not: null }, resolvedAt: null,
          OR: [{ authorId: actor.id }, { helperId: actor.id }] },
        select: { id: true, taskId: true, author: { select: CHAT_PERSON }, helper: { select: CHAT_PERSON } },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      chats: chats.map(t => ({ id: t.id, title: t.title, unread: t._count.comments, first: t.comments[0]?.id })),
      requests,
    };
  }

  private async chatAccess(id: string, actor: AuthUser, write = false) {
    const access = await this.findAccessTask(id);
    if (!this.perms.canView(actor, access)) {
      throw new ForbiddenException('You do not have access to this task');
    }
    if (write && membership(actor, access.projectId) === 'VIEWER') {
      throw new ForbiddenException('Project viewers have read-only access');
    }
    return access;
  }

  async participants(id: string, actor: AuthUser) {
    return this.chatPeople(await this.chatAccess(id, actor), actor.id);
  }

  private async chatPeople(access: Awaited<ReturnType<TasksService['findAccessTask']>>, exclude: string) {
    const assigned = this.collectDepartmentIds(access.assignments);
    const departments = access.departmentId ? [...assigned, access.departmentId] : assigned;
    const direct = [access.createdById, ...access.assignments.map(a => a.assignedById),
      ...this.collectUserIds(access.assignments), ...access.editGrants.map(g => g.userId)];
    const candidates = await this.prisma.user.findMany({
      where: { isActive: true, id: { not: exclude }, OR: [
        ...(access.projectId ? [{ memberships: { some: { projectId: access.projectId, removedAt: null } } }] : []),
        { id: { in: direct } }, { departmentId: { in: assigned } },
        { comments: { some: { taskId: access.id } } },
        { role: Role.MANAGER, OR: [
          { departmentId: { in: departments } },
          { managedDepartments: { some: { id: { in: departments } } } },
        ] },
      ] },
      select: { ...CHAT_PERSON, memberships: true, role: true, departmentId: true, email: true,
        managedDepartments: { select: { id: true } } },
      orderBy: { fullName: 'asc' },
    });
    return candidates.filter(u => this.perms.canView({
      ...u, managedDepartmentIds: u.managedDepartments.map(d => d.id),
    }, access)).map(({ id, fullName, role, memberships }) => ({
      id, fullName, role, canHelp: role !== Role.EMPLOYEE || memberships.some(m =>
        m.projectId === access.projectId && !m.removedAt && manages(m.role)),
    }));
  }

  async typing(id: string, actor: AuthUser, state: 'start' | 'stop') {
    const access = await this.chatAccess(id, actor, true);
    const viewers = await this.allowedViewers(access, this.notifications.viewers(id));
    viewers.delete(actor.id);
    const data = JSON.stringify({ id: actor.id, name: actor.fullName, state });
    this.notifications.refreshChat(id, viewers, `typing:${data}`);
    return { success: true };
  }

  async react(id: string, commentId: string, emoji: string, actor: AuthUser) {
    const access = await this.chatAccess(id, actor, true);
    if (!await this.prisma.taskComment.findFirst({ where: { id: commentId, taskId: id }, select: { id: true } })) {
      throw new NotFoundException('Message not found');
    }
    const key = { commentId, userId: actor.id };
    if (emoji) {
      await this.prisma.chatReaction.upsert({
        where: { commentId_userId: key }, create: { ...key, emoji }, update: { emoji },
      });
    } else {
      await this.prisma.chatReaction.deleteMany({ where: key });
    }
    const viewers = await this.allowedViewers(access, this.notifications.viewers(id));
    this.notifications.refreshChat(id, viewers);
    return { success: true };
  }

  async resolveHelp(id: string, commentId: string, actor: AuthUser) {
    const access = await this.chatAccess(id, actor, true);
    const request = await this.prisma.taskComment.findFirst({
      where: { id: commentId, taskId: id, helperId: { not: null } },
      select: { helperId: true, authorId: true },
    });
    if (!request) throw new NotFoundException('Help request not found');
    if (actor.id !== request.authorId && actor.id !== request.helperId && !this.perms.canAssign(actor, access)) {
      throw new ForbiddenException('You cannot resolve this request');
    }
    await this.prisma.taskComment.updateMany({
      where: { id: commentId, resolvedAt: null }, data: { resolvedAt: new Date() },
    });
    await this.refreshViewers(access);
    return { success: true };
  }

  async addComment(
    id: string, body: string, actor: AuthUser, replyToId?: string, file?: Express.Multer.File,
    mentions?: string, helperId?: string,
  ) {
    const access = await this.chatAccess(id, actor, true);
    if (!body && !file) throw new BadRequestException('Enter a message or attach a file');
    if (file && !file.size) throw new BadRequestException('Choose a non-empty file');
    const mentionIds = mentions ? [...new Set(mentions.split(','))] : [];
    if (helperId && !body) throw new BadRequestException('Describe what you need help with');
    if (mentionIds.length || helperId) {
      const people = await this.chatPeople(access, actor.id);
      if (mentionIds.length > 10 || mentionIds.some(uid => !people.some(p => p.id === uid))) {
        throw new BadRequestException('Select up to 10 current task participants');
      }
      if (helperId && !people.some(p => p.id === helperId && p.canHelp)) {
        throw new BadRequestException('Select a manager or administrator on this task');
      }
    }
    const parent = replyToId && await this.prisma.taskComment.findFirst({
      where: { id: replyToId, taskId: id },
      select: { authorId: true },
    });
    if (replyToId && !parent) {
      throw new BadRequestException('Reply to a message from this task');
    }
    const comment = await this.prisma.$transaction(async (tx) => {
      const created = await tx.taskComment.create({
        data: {
          taskId: id, authorId: actor.id, body, replyToId, helperId,
          mentions: mentionIds.length ? { connect: mentionIds.map(id => ({ id })) } : undefined,
          file: file ? { create: chatFileData(file) } : undefined,
        },
        include: COMMENT_INCLUDE,
      });
      await this.log(tx, id, actor.id, ActivityAction.COMMENTED, {
        commentId: created.id,
      });
      return created;
    });

    // A failed alert must not make a saved message look unsent.
    try {
      const extra = access.assignments.map(a => a.assignedById);
      extra.push(...mentionIds);
      if (helperId) extra.push(helperId);
      if (parent) extra.push(parent.authorId);
      const allowed = await this.refreshViewers(access, extra);
      await this.notifications.notify({
        type: NotificationType.COMMENTED,
        taskId: id,
        taskTitle: access.title,
        actorId: actor.id,
        actorName: actor.fullName,
        commentId: comment.id,
        mentionIds, helperId,
        replyAuthorId: parent ? parent.authorId : undefined,
        userIds: [
          access.createdById,
          ...this.collectUserIds(access.assignments),
          ...extra.filter(uid => allowed.has(uid)),
        ],
        departmentIds: this.collectDepartmentIds(access.assignments),
      });
    } catch (error) {
      Logger.error('Could not deliver task chat updates', error, TasksService.name);
    }

    return comment;
  }

  async receipts(id: string, actor: AuthUser) {
    await this.chatAccess(id, actor);
    // Only the sender can inspect readership. Return each profile once.
    const where = { comment: { taskId: id, authorId: actor.id } };
    return this.prisma.user.findMany({
      where: { chatReceipts: { some: where } },
      select: {
        id: true, fullName: true, avatarUrl: true,
        chatReceipts: { where, select: { commentId: true, deliveredAt: true, seenAt: true } },
      },
      orderBy: { fullName: 'asc' },
    });
  }

  async acknowledge(id: string, dto: CommentReceiptDto, actor: AuthUser) {
    await this.chatAccess(id, actor);
    const messages = await this.prisma.taskComment.findMany({
      where: { taskId: id, id: { in: dto.commentIds }, authorId: { not: actor.id } },
      select: { id: true, authorId: true },
      orderBy: { id: 'asc' },
    });
    if (messages.length !== dto.commentIds.length) {
      throw new BadRequestException('Only incoming messages in this task can be acknowledged');
    }

    const seen = dto.status === 'seen';
    const userId = actor.id;
    const changed = await this.prisma.$transaction(async tx => {
      const now = new Date();
      const added = await tx.taskCommentReceipt.createMany({
        data: messages.map(({ id: commentId }) => ({
          commentId, userId, deliveredAt: now, seenAt: seen ? now : null,
        })),
        skipDuplicates: true,
      });
      if (!seen) return added.count;
      const updated = await tx.taskCommentReceipt.updateMany({
        where: { userId, commentId: { in: dto.commentIds }, seenAt: null },
        data: { seenAt: new Date() },
      });
      return added.count + updated.count;
    });
    if (changed) {
      if (seen) this.notifications.refreshInbox(new Set([actor.id]));
      this.notifications.refreshChat(id, new Set(messages.map(m => m.authorId)), 'receipts');
    }
    return { changed };
  }

  listComments(id: string, actor: AuthUser) {
    return this.findAccessTask(id).then((access) => {
      if (!this.perms.canView(actor, access)) {
        throw new ForbiddenException('You do not have access to this task');
      }
      return this.prisma.taskComment.findMany({
        where: { taskId: id },
        include: COMMENT_INCLUDE,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      });
    });
  }

  listActivity(id: string, actor: AuthUser) {
    return this.findAccessTask(id).then((access) => {
      if (!this.perms.canView(actor, access)) {
        throw new ForbiddenException('You do not have access to this task');
      }
      return this.prisma.taskActivityLog.findMany({
        where: { taskId: id },
        include: { actor: { select: SAFE_USER_SELECT } },
        orderBy: { createdAt: 'desc' },
      });
    });
  }

  // -------------------------------------------------------------------------
  // Stats
  // -------------------------------------------------------------------------

  async stats(actor: AuthUser) {
    const visibility = taskVisibility(actor);
    const base: Prisma.TaskWhereInput = {
      AND: [visibility, { deletedAt: null }],
    };
    const now = new Date();
    const inSevenDays = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
    const assigneeFilter: Prisma.TaskAssignmentWhereInput = {
      OR: [
        { userId: actor.id },
        ...(actor.departmentId
          ? [{ departmentId: actor.departmentId }]
          : []),
      ],
    };

    const [total, byStatusRaw, byPriorityRaw, overdue, dueSoon, assignedToMe, createdByMe] =
      await this.prisma.$transaction([
        this.prisma.task.count({ where: base }),
        this.prisma.task.groupBy({
          by: ['status'],
          where: base,
          orderBy: { status: 'asc' },
          _count: { _all: true },
        }),
        this.prisma.task.groupBy({
          by: ['priority'],
          where: base,
          orderBy: { priority: 'asc' },
          _count: { _all: true },
        }),
        this.prisma.task.count({
          where: {
            AND: [
              base,
              {
                dueDate: { lt: now },
                status: { notIn: CLOSED_STATUSES },
              },
            ],
          },
        }),
        this.prisma.task.count({
          where: {
            AND: [
              base,
              {
                dueDate: { gte: now, lte: inSevenDays },
                status: { notIn: CLOSED_STATUSES },
              },
            ],
          },
        }),
        this.prisma.task.count({
          where: {
            AND: [base, { assignments: { some: assigneeFilter } }],
          },
        }),
        this.prisma.task.count({
          where: { AND: [base, { createdById: actor.id }] },
        }),
      ]);

    const toRecord = (rows: unknown[], key: string) =>
      rows.reduce<Record<string, number>>((acc, row) => {
        const r = row as Record<string, unknown> & {
          _count: { _all: number };
        };
        acc[String(r[key])] = r._count._all;
        return acc;
      }, {});

    return {
      total,
      overdue,
      dueSoon,
      assignedToMe,
      createdByMe,
      byStatus: toRecord(byStatusRaw, 'status'),
      byPriority: toRecord(byPriorityRaw, 'priority'),
    };
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  private collectUserIds(
    assignments: { userId: string | null }[],
  ): string[] {
    return assignments
      .map((a) => a.userId)
      .filter((value): value is string => Boolean(value));
  }

  private collectDepartmentIds(
    assignments: { departmentId: string | null }[],
  ): string[] {
    return assignments
      .map((a) => a.departmentId)
      .filter((value): value is string => Boolean(value));
  }

  private async refreshViewers(
    access: Awaited<ReturnType<TasksService['findAccessTask']>>,
    extra: string[] = [],
  ) {
    const allowed = await this.allowedViewers(access, [...extra, ...this.notifications.connectedUsers()]);
    this.notifications.refreshChat(access.id, allowed);
    this.notifications.refreshInbox(allowed);
    return allowed;
  }

  private async allowedViewers(
    access: Awaited<ReturnType<TasksService['findAccessTask']>>, ids: string[],
  ) {
    const candidates = await this.prisma.user.findMany({
      where: {
        id: { in: [...new Set(ids)] },
        isActive: true,
      },
      select: {
        id: true, email: true, fullName: true, departmentId: true, role: true, memberships: true,
        managedDepartments: { select: { id: true } },
      },
    });
    // Former participants may no longer be allowed to read this task.
    const allowed = new Set(candidates.filter(user => this.perms.canView({
      ...user, managedDepartmentIds: user.managedDepartments.map(d => d.id),
    }, access)).map(user => user.id));
    return allowed;
  }

  private async findAccessTask(id: string) {
    const task = await this.prisma.task.findFirst({
      where: { id, deletedAt: null },
      include: {
        assignments: { select: { userId: true, departmentId: true, assignedById: true, assignedAt: true } },
        editGrants: { select: { userId: true } },
      },
    });
    if (!task) throw new NotFoundException('Task not found');
    return task;
  }

  private buildWhere(query: QueryTasksDto, actor: AuthUser): Prisma.TaskWhereInput {
    const and: Prisma.TaskWhereInput[] = [
      taskVisibility(actor),
      { deletedAt: null },
    ];

    if (query.status) and.push({ status: query.status });
    if (query.priority) and.push({ priority: query.priority });
    if (query.categoryId) and.push({ categoryId: query.categoryId });
    if (query.departmentId) and.push({ departmentId: query.departmentId });
    if (query.projectId) and.push({ projectId: query.projectId });
    if (query.createdById) and.push({ createdById: query.createdById });
    if (query.assigneeId) {
      and.push({ assignments: { some: { userId: query.assigneeId } } });
    }
    if (query.overdue) {
      and.push({
        dueDate: { lt: new Date() },
        status: { notIn: CLOSED_STATUSES },
      });
    }
    if (query.search) {
      and.push({
        OR: [
          { title: { contains: query.search, mode: 'insensitive' } },
          { description: { contains: query.search, mode: 'insensitive' } },
        ],
      });
    }
    if (query.scope === 'review') {
      const roles = actor.memberships?.filter(m => !m.removedAt) ?? [];
      const managed = roles.filter(m => manages(m.role)).map(m => m.projectId);
      const restricted = roles.filter(m => !manages(m.role)).map(m => m.projectId);
      and.push({ status: TaskStatus.IN_REVIEW });
      if (actor.role === Role.EMPLOYEE) {
        if (!managed.length) throw new ForbiddenException('Reviewer access required');
        and.push({ projectId: { in: managed } });
      } else if (actor.role === Role.MANAGER) {
        const ids = departmentScope(actor) ?? [];
        and.push({ OR: [
          { projectId: { in: managed } },
          { createdById: actor.id },
          { departmentId: { in: ids } },
          { assignments: { some: { departmentId: { in: ids } } } },
        ] });
        if (restricted.length) and.push({ OR: [{ projectId: null }, { projectId: { notIn: restricted } }] });
      }
    }
    if (query.scope === 'assigned') {
      and.push({
        assignments: {
          some: {
            OR: [
              { userId: actor.id },
              ...(actor.departmentId
                ? [{ departmentId: actor.departmentId }]
                : []),
            ],
          },
        },
      });
    }
    if (query.scope === 'created') {
      and.push({ createdById: actor.id });
    }
    if (query.scope === 'department' && actor.departmentId) {
      and.push({
        OR: [
          { departmentId: actor.departmentId },
          { assignments: { some: { departmentId: actor.departmentId } } },
        ],
      });
    }

    return { AND: and };
  }

  private async assertRelations(actor: AuthUser, input: {
    categoryId?: string | null;
    owningDepartmentId?: string | null;
    projectId?: string | null;
    assigneeIds?: string[];
    departmentIds?: string[];
  }): Promise<{ projectDepartmentId: string | null }> {
    if (input.categoryId) {
      const category = await this.prisma.taskCategory.findUnique({
        where: { id: input.categoryId },
      });
      if (!category) throw new BadRequestException('Category not found');
    }
    if (input.owningDepartmentId) {
      const dept = await this.prisma.department.findUnique({
        where: { id: input.owningDepartmentId },
      });
      if (!dept) throw new BadRequestException('Department not found');
    }
    let projectDepartmentId: string | null = null;
    if (input.projectId) {
      const project = await this.prisma.project.findUnique({
        where: { id: input.projectId },
      });
      if (!project) throw new BadRequestException('Project not found');
      projectDepartmentId = project.departmentId;
      if (
        input.owningDepartmentId &&
        input.owningDepartmentId !== project.departmentId
      ) {
        throw new BadRequestException(
          "Task department must match the project's department",
        );
      }
    }
    const scope = departmentScope(actor);
    const role = membership(actor, input.projectId);
    const scoped = role && role !== 'REMOVED' && role !== 'VIEWER';
    if (scope && !scoped && actor.role === Role.MANAGER &&
        [input.owningDepartmentId, projectDepartmentId].some(id => id && !scope.includes(id))) {
      throw new ForbiddenException('Only your departments can be assigned to this task');
    }
    const projectOnly = scoped && (actor.role === Role.EMPLOYEE ||
      (scope && !!projectDepartmentId && !scope.includes(projectDepartmentId)));
    if (scope && input.departmentIds?.some(id => projectOnly || !scope.includes(id))) {
      throw new ForbiddenException('You cannot assign this department');
    }
    const people = input.assigneeIds ?? [];
    if (people.length && input.projectId) {
      const blocked = await this.prisma.projectMember.count({
        where: { projectId: input.projectId, userId: { in: people },
          OR: [{ removedAt: { not: null } }, { role: 'VIEWER' }] },
      });
      if (blocked) throw new ForbiddenException('Viewers and removed members cannot be assigned tasks');
    }
    if (scope && people.length) {
      const choices: Prisma.UserWhereInput[] = [{ id: actor.id }];
      if (!projectOnly) choices.push({ departmentId: { in: scope } });
      if (input.projectId) choices.push({ memberships: { some: { projectId: input.projectId, removedAt: null } } });
      if (await this.prisma.user.count({ where: { id: { in: people }, OR: choices } }) !== people.length) {
        throw new ForbiddenException('Choose assignees from this project or your team');
      }
    }
    if (input.assigneeIds?.length) {
      const count = await this.prisma.user.count({
        where: { id: { in: input.assigneeIds }, isActive: true },
      });
      if (count !== input.assigneeIds.length) {
        throw new BadRequestException('One or more assignees were not found');
      }
    }
    if (input.departmentIds?.length) {
      const count = await this.prisma.department.count({
        where: { id: { in: input.departmentIds } },
      });
      if (count !== input.departmentIds.length) {
        throw new BadRequestException('One or more departments were not found');
      }
    }
    return { projectDepartmentId };
  }

  private buildAssignmentRows(
    assigneeIds: string[],
    departmentIds: string[],
    primaryAssigneeId: string | null | undefined,
    assignedById: string,
  ): AssignmentRow[] {
    if (primaryAssigneeId && !assigneeIds.includes(primaryAssigneeId)) {
      throw new BadRequestException(
        'primaryAssigneeId must be one of the assigneeIds',
      );
    }
    const primary =
      primaryAssigneeId ?? (assigneeIds.length === 1 ? assigneeIds[0] : null);

    const userRows: AssignmentRow[] = assigneeIds.map((userId) => ({
      type: AssignmentType.USER,
      userId,
      departmentId: null,
      isPrimary: userId === primary,
      assignedById,
    }));
    const deptRows: AssignmentRow[] = departmentIds.map((departmentId) => ({
      type: AssignmentType.DEPARTMENT,
      userId: null,
      departmentId,
      isPrimary: false,
      assignedById,
    }));
    return [...userRows, ...deptRows];
  }

  private async updatePrimaryAssignee(
    tx: Prisma.TransactionClient,
    taskId: string,
    primaryAssigneeId: string | null,
  ) {
    await tx.taskAssignment.updateMany({
      where: { taskId },
      data: { isPrimary: false },
    });
    if (primaryAssigneeId) {
      const result = await tx.taskAssignment.updateMany({
        where: { taskId, userId: primaryAssigneeId },
        data: { isPrimary: true },
      });
      if (result.count === 0) {
        throw new BadRequestException(
          'Primary assignee must already be assigned to the task',
        );
      }
    }
  }

  private assertDateOrder(
    start: Date | string | null | undefined,
    due: Date | string | null | undefined,
  ) {
    if (!start || !due) return;
    if (new Date(due).getTime() < new Date(start).getTime()) {
      throw new BadRequestException('dueDate cannot be before startDate');
    }
  }

  private async log(
    client: Prisma.TransactionClient | PrismaService,
    taskId: string,
    actorId: string,
    action: ActivityAction,
    metadata?: Record<string, unknown>,
  ) {
    await client.taskActivityLog.create({
      data: {
        taskId,
        actorId,
        action,
        metadata: metadata
          ? (metadata as Prisma.InputJsonValue)
          : undefined,
      },
    });
  }
}
