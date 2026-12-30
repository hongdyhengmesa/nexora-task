import { Role } from '@prisma/client';
import { AuthUser } from './interfaces/auth-user.interface';

// null means workspace-wide access. An empty list grants no department access.
export function departmentScope(actor: AuthUser): string[] | null {
  if (actor.role === Role.ADMIN) return null;
  const ids = new Set(actor.role === Role.MANAGER ? actor.managedDepartmentIds : []);
  if (actor.departmentId) ids.add(actor.departmentId);
  return [...ids];
}
