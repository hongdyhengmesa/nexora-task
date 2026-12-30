import { Role } from '@prisma/client';
import { AuthUser } from './interfaces/auth-user.interface';
import { departmentScope } from './department-scope';

export function membership(user: AuthUser, projectId?: string | null) {
  if (!projectId) return null;
  const entry = user.memberships?.find(m => m.projectId === projectId);
  return entry?.removedAt ? 'REMOVED' : entry?.role ?? null;
}

export function manages(role: ReturnType<typeof membership>) {
  return role === 'OWNER' || role === 'MANAGER';
}

export function projectAccess(actor: AuthUser, project: { id: string; departmentId: string }) {
  const role = membership(actor, project.id);
  const departments = departmentScope(actor);
  const inScope = !departments || departments.includes(project.departmentId);
  const management = actor.role !== Role.EMPLOYEE && inScope;
  const canManage = role ? manages(role) : management;
  return {
    role,
    canView: role ? role !== 'REMOVED' : inScope,
    canManage,
    canEdit: canManage && management,
    canCreateTask: canManage || role === 'MEMBER',
    canDelete: role === 'OWNER',
  };
}
