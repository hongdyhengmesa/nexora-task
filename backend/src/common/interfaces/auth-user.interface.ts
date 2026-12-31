import { ProjectRole, Role } from '@prisma/client';

/**
 * The authenticated principal attached to every request by JwtStrategy.
 * Kept intentionally small: everything a permission check needs.
 */
export interface AuthUser {
  id: string;
  expiresAt?: number;
  sessionId?: string;
  sessionVersion?: number;
  setupRequired?: boolean;
  email: string;
  fullName: string;
  role: Role;
  departmentId: string | null;
  memberships?: { projectId: string; role: ProjectRole; removedAt: Date | null }[];
  managedDepartmentIds: string[];
}
