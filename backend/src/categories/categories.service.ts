import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCategoryDto } from './dto/create-category.dto';
import { UpdateCategoryDto } from './dto/update-category.dto';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  findAll() {
    return this.prisma.taskCategory.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { tasks: true } } },
    });
  }

  async findOne(id: string) {
    const category = await this.prisma.taskCategory.findUnique({
      where: { id },
      include: { _count: { select: { tasks: true } } },
    });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  async create(dto: CreateCategoryDto, userId: string) {
    const existing = await this.prisma.taskCategory.findUnique({
      where: { name: dto.name },
    });
    if (existing) throw new BadRequestException('Category name already exists');
    return this.prisma.taskCategory.create({
      data: {
        name: dto.name,
        color: dto.color ?? '#6366f1',
        description: dto.description ?? null,
        createdById: userId,
      },
      include: { _count: { select: { tasks: true } } },
    });
  }

  async update(id: string, dto: UpdateCategoryDto) {
    await this.findOne(id);
    if (dto.name) {
      const dup = await this.prisma.taskCategory.findFirst({
        where: { name: dto.name, NOT: { id } },
      });
      if (dup) throw new BadRequestException('Category name already exists');
    }
    return this.prisma.taskCategory.update({
      where: { id },
      data: dto,
      include: { _count: { select: { tasks: true } } },
    });
  }

  async remove(id: string) {
    await this.findOne(id);
    await this.prisma.taskCategory.delete({ where: { id } });
    return { success: true };
  }
}
