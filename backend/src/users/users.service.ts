import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { departmentScope } from '../common/department-scope';
import { Prisma, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { CreateUserDto } from './dto/create-user.dto';
import { UpdateUserDto } from './dto/update-user.dto';
import { QueryUsersDto } from './dto/query-users.dto';

const USER_WITH_DEPT = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  jobTitle: true,
  avatarUrl: true,
  isActive: true,
  departmentId: true,
  createdAt: true,
  department: { select: { id: true, name: true, code: true } },
} satisfies Prisma.UserSelect;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async background(userId: string) {
    const row = await this.prisma.workspaceBackground.findUnique({ where: { userId } });
    return { image: row ? 'data:image/jpeg;base64,' + Buffer.from(row.image).toString('base64') : null };
  }

  async setBackground(userId: string, bytes: Buffer) {
    const image = new Uint8Array(bytes);
    await this.prisma.workspaceBackground.upsert({
      where: { userId }, create: { userId, image }, update: { image },
      select: { userId: true },
    });
    return { success: true };
  }

  async removeBackground(userId: string) {
    await this.prisma.workspaceBackground.deleteMany({ where: { userId } });
    return { success: true };
  }

  findAll(query: QueryUsersDto, actor: AuthUser) {
    const where: Prisma.UserWhereInput = {};
    const allowed = departmentScope(actor);
    if (allowed) where.AND = [{ OR: [
      { id: actor.id }, { departmentId: { in: allowed } },
    ] }];
    if (query.role) where.role = query.role;
    if (query.departmentId) where.departmentId = query.departmentId;
    if (query.q) {
      where.OR = [
        { fullName: { contains: query.q, mode: 'insensitive' } },
        { email: { contains: query.q, mode: 'insensitive' } },
        { jobTitle: { contains: query.q, mode: 'insensitive' } },
      ];
    }
    return this.prisma.user.findMany({
      where,
      select: USER_WITH_DEPT,
      orderBy: { fullName: 'asc' },
    });
  }

  async findOne(id: string, actor?: AuthUser) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: USER_WITH_DEPT,
    });
    if (!user) throw new NotFoundException('User not found');
    if (actor && actor.id !== id && actor.role !== Role.ADMIN &&
      (actor.role !== Role.MANAGER || !user.departmentId || !departmentScope(actor)?.includes(user.departmentId))) {
      throw new ForbiddenException('This person is outside your team');
    }
    return user;
  }

  async create(dto: CreateUserDto) {
    if (dto.role === Role.ADMIN) throw new ForbiddenException('Cannot create another administrator');
    const email = dto.email.toLowerCase();
    const existing = await this.prisma.user.findUnique({ where: { email } });
    if (existing) throw new BadRequestException('Email already in use');
    if (dto.departmentId) await this.assertDepartment(dto.departmentId);

    const passwordHash = await bcrypt.hash(dto.password, 10);
    return this.prisma.user.create({
      data: {
        email,
        passwordHash,
        fullName: dto.fullName,
        role: dto.role ?? Role.EMPLOYEE,
        departmentId: dto.departmentId ?? null,
        jobTitle: dto.jobTitle ?? null,
      },
      select: USER_WITH_DEPT,
    });
  }

  async update(id: string, dto: UpdateUserDto, actor: AuthUser) {
    const target = await this.prisma.user.findUnique({ where: { id } });
    if (!target) throw new NotFoundException('User not found');

    const isAdmin = actor.role === Role.ADMIN;
    const isSelf = actor.id === id;
    if ((!isSelf && target.role === Role.ADMIN) || dto.role === Role.ADMIN ||
        (isSelf && (dto.role !== undefined || dto.isActive !== undefined))) {
      throw new ForbiddenException('Administrator accounts and your own role are protected');
    }
    if (!isAdmin && !isSelf) {
      throw new ForbiddenException('You can only edit your own profile');
    }
    if (!isAdmin && (dto.role || dto.isActive !== undefined || dto.departmentId !== undefined)) {
      throw new ForbiddenException(
        'Only admins can change role, department, or active status',
      );
    }
    if (dto.departmentId) await this.assertDepartment(dto.departmentId);

    if (!isSelf && [dto.email, dto.phone, dto.accent, dto.mutedEvents].some(v => v !== undefined)) {
      throw new ForbiddenException('Only the account owner can change these settings');
    }
    const email = dto.email?.toLowerCase();
    const changingCredentials = isSelf && (dto.password || (email && email !== target.email));
    if (changingCredentials) {
      if (!dto.currentPassword || !(await bcrypt.compare(dto.currentPassword, target.passwordHash))) {
        throw new BadRequestException('Current password is incorrect');
      }
      if (dto.password && Buffer.byteLength(dto.password) > 72) {
        throw new BadRequestException('New password must be at most 72 bytes');
      }
    }
    if (dto.fullName !== undefined && (!dto.fullName || dto.fullName.trim().length < 2)) {
      throw new BadRequestException('Enter your full name');
    }

    const data: Prisma.UserUpdateInput = {
      email,
      phone: dto.phone === undefined ? undefined : dto.phone?.trim() || null,
      accent: dto.accent ?? undefined,
      mutedEvents: dto.mutedEvents ?? undefined,
      fullName: dto.fullName?.trim(),
      jobTitle: dto.jobTitle,
      avatarUrl: dto.avatarUrl,
      role: dto.role,
      isActive: dto.isActive,
    };
    if (dto.departmentId !== undefined) {
      data.department = dto.departmentId
        ? { connect: { id: dto.departmentId } }
        : { disconnect: true };
    }
    if (dto.password || (email && email !== target.email) || dto.isActive === false) {
      data.sessionVersion = { increment: 1 };
      data.resetCodeHash = null;
      data.resetExpiresAt = null;
      data.resetRequestedAt = null;
      data.resetAttempts = 0;
    }
    if (dto.password) {
      data.passwordHash = await bcrypt.hash(dto.password, 10);
    }

    try {
      return await this.prisma.user.update({
        where: { id, passwordHash: changingCredentials ? target.passwordHash : undefined },
        data,
        select: USER_WITH_DEPT,
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === 'P2002') throw new BadRequestException('Email already in use');
        if (error.code === 'P2025') throw new BadRequestException('Account changed. Please try again.');
      }
      throw error;
    }
  }

  async deactivate(id: string, actor: AuthUser) {
    if (actor.id === id) {
      throw new BadRequestException('You cannot deactivate your own account');
    }
    const target = await this.findOne(id);
    if (target.role === Role.ADMIN) throw new ForbiddenException('Cannot deactivate another administrator');
    return this.prisma.user.update({
      where: { id },
      data: { isActive: false, sessionVersion: { increment: 1 }, resetCodeHash: null, resetExpiresAt: null, resetRequestedAt: null, resetAttempts: 0 },
      select: USER_WITH_DEPT,
    });
  }

  private async assertDepartment(id: string) {
    const dept = await this.prisma.department.findUnique({ where: { id } });
    if (!dept) throw new BadRequestException('Department not found');
  }
}
