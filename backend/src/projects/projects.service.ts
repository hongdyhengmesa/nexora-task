import { projectAccess } from '../common/project-access';
import { taskVisibility } from '../common/task-visibility';
import { departmentScope } from '../common/department-scope';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import {
  DEPARTMENT_BRIEF_SELECT,
  SAFE_USER_SELECT,
  PROJECT_BRIEF_SELECT,
} from '../common/prisma-selects';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { CreateProjectDto } from './dto/create-project.dto';
import { UpdateProjectDto } from './dto/update-project.dto';
import { QueryProjectsDto } from './dto/query-projects.dto';

const PROJECT_INCLUDE = {
  department: { select: DEPARTMENT_BRIEF_SELECT },
  manager: { select: SAFE_USER_SELECT },
} satisfies Prisma.ProjectInclude;

function projectDetails(actor: AuthUser) {
  return {
    ...PROJECT_INCLUDE,
    memberships: {
      where: { removedAt: null },
      select: { role: true, user: { select: { id: true, fullName: true } } },
    },
    tasks: {
      where: { ...taskVisibility(actor), deletedAt: null },
      select: {
        status: true,
        assignments: {
          select: {
            user: { select: { id: true, fullName: true } },
            department: { select: { id: true, name: true } },
          },
        },
      },
    },
  } satisfies Prisma.ProjectInclude;
}

type ProjectDetails = Prisma.ProjectGetPayload<{ include: ReturnType<typeof projectDetails> }>;

function summarize({ tasks, memberships = [], ...project }: ProjectDetails, actor: AuthUser) {
  const byStatus: Record<string, number> = {};
  const people = new Map<string, { id: string; fullName: string }>();
  for (const entry of memberships) people.set(entry.user.id, entry.user);
  const teams = new Map<string, { id: string; name: string }>();
  if (project.manager) {
    const { id, fullName } = project.manager;
    people.set(id, { id, fullName });
  }
  for (const task of tasks) {
    byStatus[task.status] = (byStatus[task.status] ?? 0) + 1;
    for (const { user, department } of task.assignments) {
      if (user) people.set(user.id, user);
      if (department) teams.set(department.id, department);
    }
  }
  return {
    ...project,
    _count: { tasks: tasks.length },
    byStatus,
    access: projectAccess(actor, project),
    members: [...people.values()].map(user => ({
      ...user, role: memberships.find(m => m.user.id === user.id)?.role,
    })),
    teams: [...teams.values()],
  };
}

@Injectable()
export class ProjectsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(query: QueryProjectsDto, actor: AuthUser) {
    const where: Prisma.ProjectWhereInput = {};
    const allowed = departmentScope(actor);

    const joined = actor.memberships?.filter(m => !m.removedAt).map(m => m.projectId) ?? [];
    const removed = actor.memberships?.filter(m => m.removedAt).map(m => m.projectId) ?? [];
    if (allowed !== null) {
      if (joined.length) where.AND = [{ OR: [{ departmentId: { in: allowed } }, { id: { in: joined } }] }];
      else where.departmentId = { in: allowed };
    }
    if (removed.length) where.id = { notIn: removed };
    if (query.departmentId) {
      where.AND = [...(Array.isArray(where.AND) ? where.AND : []), { departmentId: query.departmentId }];
    }

    if (query.search) {
      where.OR = [
        { name: { contains: query.search, mode: 'insensitive' } },
        { description: { contains: query.search, mode: 'insensitive' } },
      ];
    }

    if (query.view === 'brief') {
      return this.prisma.project.findMany({
        where,
        select: PROJECT_BRIEF_SELECT,
        orderBy: { name: 'asc' },
      });
    }

    const projects = await this.prisma.project.findMany({
      where,
      include: projectDetails(actor),
      orderBy: [{ name: 'asc' }],
    });
    return projects.map(p => summarize(p, actor));
  }

  async findOne(id: string, actor: AuthUser) {
    const project = await this.prisma.project.findUnique({
      where: { id },
      include: projectDetails(actor),
    });
    if (!project) throw new NotFoundException('Project not found');
    if (!projectAccess(actor, project).canView) {
      throw new ForbiddenException('You do not have access to this project');
    }
    const result = summarize(project, actor);
    const pendingInvites = result.access.canManage ? await this.prisma.invitation.findMany({
      where: { projectId: id, acceptedAt: null, revokedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, email: true, projectRole: true, expiresAt: true },
    }) : [];
    return result.access.canManage ? { ...result, pendingInvites } : result;
  }

  async create(dto: CreateProjectDto, actor: AuthUser) {
    this.assertCanManageDepartment(actor, dto.departmentId);
    this.assertDateOrder(dto.startDate, dto.dueDate);

    const managerId =
      dto.managerId ?? (actor.role === Role.MANAGER ? actor.id : null);
    if (managerId) await this.assertUser(managerId, actor);

    const duplicate = await this.prisma.project.findFirst({
      where: { departmentId: dto.departmentId, name: dto.name.trim() },
    });
    if (duplicate) {
      throw new BadRequestException(
        'This department already has a project with that name',
      );
    }

    return this.prisma.project.create({
      data: {
        memberships: { create: { userId: actor.id, role: 'OWNER' } },
        name: dto.name.trim(),
        description: dto.description ?? null,
        departmentId: dto.departmentId,
        managerId,
        startDate: dto.startDate ? new Date(dto.startDate) : null,
        dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
      },
      include: {
        ...PROJECT_INCLUDE,
        _count: { select: { tasks: { where: { ...taskVisibility(actor), deletedAt: null } } } },
      },
    });
  }

  async update(id: string, dto: UpdateProjectDto, actor: AuthUser) {
    const project = await this.prisma.project.findUnique({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    if (!projectAccess(actor, project).canEdit) {
      throw new ForbiddenException(
        'Only admins or managers of this department can edit the project',
      );
    }

    const departmentId = dto.departmentId ?? project.departmentId;
    if (dto.departmentId && dto.departmentId !== project.departmentId) {
      this.assertCanManageDepartment(actor, dto.departmentId);
    }

    const startDate =
      dto.startDate !== undefined ? dto.startDate : project.startDate;
    const dueDate = dto.dueDate !== undefined ? dto.dueDate : project.dueDate;
    this.assertDateOrder(startDate, dueDate);

    if (dto.managerId) await this.assertUser(dto.managerId, actor);

    if (dto.name !== undefined || dto.departmentId !== undefined) {
      const duplicate = await this.prisma.project.findFirst({
        where: {
          id: { not: id },
          departmentId,
          name: (dto.name ?? project.name).trim(),
        },
      });
      if (duplicate) {
        throw new BadRequestException(
          'This department already has a project with that name',
        );
      }
    }

    return this.prisma.project.update({
      where: { id },
      data: {
        name: dto.name?.trim(),
        description: dto.description,
        departmentId: dto.departmentId,
        managerId: dto.managerId,
        startDate:
          dto.startDate !== undefined
            ? dto.startDate
              ? new Date(dto.startDate)
              : null
            : undefined,
        dueDate:
          dto.dueDate !== undefined
            ? dto.dueDate
              ? new Date(dto.dueDate)
              : null
            : undefined,
      },
      include: {
        ...PROJECT_INCLUDE,
        _count: { select: { tasks: { where: { ...taskVisibility(actor), deletedAt: null } } } },
      },
    });
  }

  async remove(id: string, actor: AuthUser) {
    const project = await this.prisma.project.findUnique({ where: { id } });
    if (!project) throw new NotFoundException('Project not found');
    if (!projectAccess(actor, project).canDelete) {
      throw new ForbiddenException(
        'Only the project owner can delete this project',
      );
    }
    await this.prisma.project.delete({ where: { id } });
    return { success: true };
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  private canViewProject(actor: AuthUser, departmentId: string) {
    const allowed = departmentScope(actor);
    return allowed === null || allowed.includes(departmentId);
  }

  private canManageDepartment(actor: AuthUser, departmentId: string) {
    return this.canViewProject(actor, departmentId);
  }

  private assertCanManageDepartment(actor: AuthUser, departmentId: string) {
    if (!this.canManageDepartment(actor, departmentId)) {
      throw new ForbiddenException(
        'You can only manage projects for your own departments',
      );
    }
  }

  private async assertUser(id: string, actor: AuthUser) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw new BadRequestException('Project manager not found');
    const scope = departmentScope(actor);
    if (scope && actor.id !== id && (!user.departmentId || !scope.includes(user.departmentId))) {
      throw new ForbiddenException('Project manager outside your team');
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
}
