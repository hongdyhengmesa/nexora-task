import { manages, membership } from '../common/project-access';
import { Injectable } from '@nestjs/common';
import { Role, TaskStatus } from '@prisma/client';
import { AuthUser } from '../common/interfaces/auth-user.interface';

export interface TaskAccessShape {
  projectId?: string | null;
  createdById: string;
  departmentId: string | null;
  assignments: { userId: string | null; departmentId: string | null }[];
  editGrants: { userId: string }[];
}

/**
 * Single source of truth for task authorization.
 * Role + ownership based, with explicit per-task edit grants.
 */
@Injectable()
export class TaskPermissionsService {
  private isAdmin(user: AuthUser) {
    return user.role === Role.ADMIN;
  }

  private hasEditGrant(user: AuthUser, task: TaskAccessShape) {
    return task.editGrants.some((g) => g.userId === user.id);
  }

  /** Direct user assignment or assignment to the user's/managed department. */
  isAssignee(user: AuthUser, task: TaskAccessShape) {
    return task.assignments.some(
      (a) =>
        a.userId === user.id ||
        (a.departmentId != null &&
          (a.departmentId === user.departmentId ||
            (user.role === Role.MANAGER && user.managedDepartmentIds.includes(a.departmentId)))),
    );
  }

  /** Manager authority over the task's owning or assigned departments. */
  private managesTaskDepartment(user: AuthUser, task: TaskAccessShape) {
    if (user.role !== Role.MANAGER) return false;
    const deptIds = new Set<string>();
    if (task.departmentId) deptIds.add(task.departmentId);
    for (const a of task.assignments) {
      if (a.departmentId) deptIds.add(a.departmentId);
    }
    return [...deptIds].some(
      (id) =>
        user.managedDepartmentIds.includes(id) || user.departmentId === id,
    );
  }

  canView(user: AuthUser, task: TaskAccessShape) {
    const role = membership(user, task.projectId);
    if (role) return role !== 'REMOVED';
    if (this.isAdmin(user)) return true;
    if (task.createdById === user.id) return true;
    if (this.isAssignee(user, task)) return true;
    if (this.hasEditGrant(user, task)) return true;
    return this.managesTaskDepartment(user, task);
  }

  canEdit(user: AuthUser, task: TaskAccessShape) {
    const role = membership(user, task.projectId);
    if (role) return manages(role) || (role === 'MEMBER' && this.isAssignee(user, task));
    if (this.isAdmin(user)) return true;
    if (task.createdById === user.id) return true;
    if (this.hasEditGrant(user, task)) return true;
    return this.managesTaskDepartment(user, task);
  }

  canDelete(user: AuthUser, task: TaskAccessShape) {
    return this.canAssign(user, task);
  }

  canAssign(user: AuthUser, task: TaskAccessShape) {
    const role = membership(user, task.projectId);
    if (role) return manages(role);
    return this.isAdmin(user) || (user.role === Role.MANAGER &&
      (task.createdById === user.id || this.managesTaskDepartment(user, task)));
  }

  canManageGrants(user: AuthUser, task: TaskAccessShape) {
    return this.canAssign(user, task);
  }

  allowedStatuses(user: AuthUser, task: TaskAccessShape & { status: TaskStatus }): TaskStatus[] {
    const role = membership(user, task.projectId);
    if (role === 'REMOVED' || role === 'VIEWER') return [];
    const reviewer = this.canAssign(user, task);
    if (task.status === TaskStatus.IN_REVIEW) {
      return reviewer ? [TaskStatus.COMPLETED, TaskStatus.IN_PROGRESS] : [];
    }
    if (task.status === TaskStatus.COMPLETED || task.status === TaskStatus.CANCELLED) {
      return reviewer ? [TaskStatus.TODO] : [];
    }
    if (!reviewer && !this.isAssignee(user, task) && !this.canEdit(user, task)) return [];
    const choices: TaskStatus[] = [TaskStatus.IN_PROGRESS, TaskStatus.BLOCKED];
    if (task.status === TaskStatus.IN_PROGRESS) choices.push(TaskStatus.IN_REVIEW);
    if (reviewer) choices.push(TaskStatus.TODO, TaskStatus.CANCELLED);
    return choices.filter(status => status !== task.status);
  }

  snapshot(user: AuthUser, task: TaskAccessShape & { status: TaskStatus }) {
    const allowedStatuses = this.allowedStatuses(user, task);
    return {
      canComment: this.canView(user, task) && membership(user, task.projectId) !== 'VIEWER',
      canEdit: this.canEdit(user, task),
      canDelete: this.canDelete(user, task),
      canAssign: this.canAssign(user, task),
      canManageGrants: this.canManageGrants(user, task),
      canChangeStatus: allowedStatuses.length > 0,
      allowedStatuses,
      isAssignee: this.isAssignee(user, task),
    };
  }
}
