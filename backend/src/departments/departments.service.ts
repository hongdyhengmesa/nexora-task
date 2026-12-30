import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { departmentScope } from '../common/department-scope';
import { Prisma, Role } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';

const MANAGER_BRIEF = {
  id: true,
  fullName: true,
  email: true,
  role: true,
} satisfies Prisma.UserSelect;

const MEMBER_BRIEF = {
  id: true,
  fullName: true,
  email: true,
  role: true,
  jobTitle: true,
  avatarUrl: true,
} satisfies Prisma.UserSelect;

@Injectable()
export class DepartmentsService {
  constructor(private readonly prisma: PrismaService) {}

  findAll(actor: AuthUser) {
    const ids = departmentScope(actor);
    return this.prisma.department.findMany({
      where: ids ? { id: { in: ids } } : {},
      orderBy: { name: 'asc' },
      include: {
        manager: { select: MANAGER_BRIEF },
        _count: { select: { members: true, tasks: true, projects: true } },
      },
    });
  }

  async findOne(id: string, actor?: AuthUser) {
    const ids = actor && departmentScope(actor);
    if (ids && !ids.includes(id)) throw new ForbiddenException('Department outside your team');
    const dept = await this.prisma.department.findUnique({
      where: { id },
      include: {
        manager: { select: MANAGER_BRIEF },
        members: { select: MEMBER_BRIEF, orderBy: { fullName: 'asc' } },
        _count: { select: { members: true, tasks: true, projects: true } },
      },
    });
    if (!dept) throw new NotFoundException('Department not found');
    return dept;
  }

  async create(dto: CreateDepartmentDto, actor: AuthUser) {
    if (actor.role !== Role.ADMIN) throw new ForbiddenException('Only admins can create departments');
    const dup = await this.prisma.department.findFirst({
      where: { OR: [{ name: dto.name }, { code: dto.code }] },
    });
    if (dup) {
      throw new BadRequestException('Department name or code already exists');
    }
    const managerId = dto.managerId ?? null;
    if (managerId) await this.assertUser(managerId);

    return this.prisma.department.create({
      data: {
        name: dto.name,
        code: dto.code.toUpperCase(),
        description: dto.description ?? null,
        jobTitles: normalizeJobTitles(dto.jobTitles ?? []),
        managerId,
      },
      include: { manager: { select: MANAGER_BRIEF } },
    });
  }

  async update(id: string, dto: UpdateDepartmentDto, actor: AuthUser) {
    const dept = await this.prisma.department.findUnique({ where: { id } });
    if (!dept) throw new NotFoundException('Department not found');

    if (actor.role !== Role.ADMIN) throw new ForbiddenException('Only admins can edit departments');

    if (dto.name !== undefined || dto.code !== undefined) {
      const dup = await this.prisma.department.findFirst({
        where: {
          id: { not: id },
          OR: [
            ...(dto.name !== undefined ? [{ name: dto.name }] : []),
            ...(dto.code !== undefined ? [{ code: dto.code.toUpperCase() }] : []),
          ],
        },
      });
      if (dup) {
        throw new BadRequestException('Department name or code already exists');
      }
    }

    if (dto.managerId) await this.assertUser(dto.managerId);

    return this.prisma.department.update({
      where: { id },
      data: {
        name: dto.name,
        code: dto.code?.toUpperCase(),
        description: dto.description,
        ...(dto.jobTitles !== undefined
          ? { jobTitles: normalizeJobTitles(dto.jobTitles) }
          : {}),
        managerId: dto.managerId,
      },
      include: { manager: { select: MANAGER_BRIEF } },
    });
  }

  async remove(id: string) {
    await this.findOne(id);
    await this.prisma.department.delete({ where: { id } });
    return { success: true };
  }

  private async assertUser(id: string) {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user?.isActive || user.role === Role.EMPLOYEE) {
      throw new BadRequestException('Choose an active manager or admin');
    }
  }
}

function normalizeJobTitles(titles: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const title of titles) {
    const value = title.trim();
    const key = value.toLowerCase();
    if (!value || seen.has(key)) continue;
    seen.add(key);
    result.push(value);
  }
  return result.slice(0, 50);
}
