import { Prisma, Role } from '@prisma/client';
import { AuthUser } from './interfaces/auth-user.interface';

export function taskVisibility(user: AuthUser): Prisma.TaskWhereInput {
  if (user.role === Role.ADMIN) return {};

  const or: Prisma.TaskWhereInput[] = [
    { createdById: user.id },
    { assignments: { some: { userId: user.id } } },
    { editGrants: { some: { userId: user.id } } },
  ];
  // Employees see tasks assigned to their department, not every task the
  // department happens to own.
  if (user.departmentId) {
    or.push({ assignments: { some: { departmentId: user.departmentId } } });
  }
  // Managers additionally see everything owned by or assigned to the
  // departments they manage (including their own department).
  if (user.role === Role.MANAGER) {
    const managed = new Set(user.managedDepartmentIds);
    if (user.departmentId) managed.add(user.departmentId);
    if (managed.size > 0) {
      const managedIds = [...managed];
      or.push({ departmentId: { in: managedIds } });
      or.push({
        assignments: { some: { departmentId: { in: managedIds } } },
      });
    }
  }
  const joined = user.memberships?.filter(m => !m.removedAt).map(m => m.projectId) ?? [];
  const removed = user.memberships?.filter(m => m.removedAt).map(m => m.projectId) ?? [];
  if (joined.length) or.push({ projectId: { in: joined } });
  if (removed.length) return { AND: [
    { OR: or }, { OR: [{ projectId: null }, { projectId: { notIn: removed } }] },
  ] };
  return { OR: or };
}
