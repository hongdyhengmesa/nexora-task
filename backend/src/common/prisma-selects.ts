import { Prisma } from '@prisma/client';

/**
 * Fields that are safe to return to clients. Never include passwordHash.
 */
export const SAFE_USER_SELECT = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  jobTitle: true,
  avatarUrl: true,
  isActive: true,
  departmentId: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

export type SafeUser = Prisma.UserGetPayload<{
  select: typeof SAFE_USER_SELECT;
}>;

export const DEPARTMENT_BRIEF_SELECT = {
  id: true,
  name: true,
  code: true,
} satisfies Prisma.DepartmentSelect;

export const PROJECT_BRIEF_SELECT = {
  id: true,
  name: true,
  departmentId: true,
} satisfies Prisma.ProjectSelect;
