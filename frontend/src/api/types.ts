export type Role = 'ADMIN' | 'MANAGER' | 'EMPLOYEE';
export type TaskPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type TaskStatus =
  | 'TODO'
  | 'IN_PROGRESS'
  | 'IN_REVIEW'
  | 'BLOCKED'
  | 'COMPLETED'
  | 'CANCELLED';
export type AssignmentType = 'USER' | 'DEPARTMENT';

export interface User {
  twoFactor?: boolean;
  id: string;
  email: string;
  fullName: string;
  role: Role;
  jobTitle?: string | null;
  avatarUrl?: string | null;
  phone?: string | null;
  accent?: 'indigo' | 'blue' | 'teal' | 'rose';
  mutedEvents?: NotificationType[];
  signIns?: string[];
  isActive: boolean;
  departmentId?: string | null;
  department?: DepartmentBrief | null;
  managedDepartments?: DepartmentBrief[];
  createdAt?: string;
}

export interface DepartmentBrief {
  id: string;
  name: string;
  code: string;
}

export interface Department extends DepartmentBrief {
  description?: string | null;
  jobTitles?: string[];
  manager?: Pick<User, 'id' | 'fullName' | 'email' | 'role'> | null;
  members?: User[];
  _count?: { members: number; tasks: number; projects: number };
}

export interface ProjectBrief {
  id: string;
  name: string;
  departmentId: string;
}

export type ProjectRole = 'OWNER' | 'MANAGER' | 'MEMBER' | 'VIEWER';
export type InviteRole = Exclude<ProjectRole, 'OWNER'>;

export interface ProjectInvitation {
  id: string;
  projectRole: InviteRole;
  project: { id: string; name: string };
  invitedBy: { fullName: string };
  expiresAt: string;
}

export interface Project extends ProjectBrief {
  access: {
    role: ProjectRole | null;
    canManage: boolean;
    canCreateTask: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
  pendingInvites?: { id: string; email: string; projectRole: InviteRole; expiresAt: string }[];
  byStatus?: Partial<Record<TaskStatus, number>>;
  members?: { id: string; fullName: string; role?: ProjectRole }[];
  teams?: { id: string; name: string }[];
  description?: string | null;
  department?: DepartmentBrief | null;
  manager?: Pick<User, 'id' | 'fullName' | 'email' | 'role'> | null;
  startDate?: string | null;
  dueDate?: string | null;
  _count?: { tasks: number };
  createdAt: string;
  updatedAt: string;
}

export interface ProjectInput {
  name: string;
  description?: string | null;
  departmentId: string;
  managerId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
}

export interface Category {
  id: string;
  name: string;
  color: string;
  description?: string | null;
  _count?: { tasks: number };
}

export interface Assignment {
  id: string;
  type: AssignmentType;
  user?: User | null;
  department?: DepartmentBrief | null;
  assignedBy?: User | null;
  isPrimary: boolean;
  assignedAt?: string;
}

export interface EditGrant {
  id: string;
  user: User;
  grantedBy?: User;
  grantedAt?: string;
}

export interface Attachment {
  id: string;
  fileName: string;
  fileUrl: string;
  fileSize: number;
  mimeType: string;
  uploadedBy?: User | null;
  createdAt: string;
}

export interface ChatFile {
  fileName: string;
  fileSize: number;
  mimeType: string;
}

export type ChatPerson = Pick<User, 'id' | 'fullName'>;
export type Participant = ChatPerson & { canHelp: boolean; role: Role };
export interface Inbox {
  chats: { id: string; title: string; unread: number; first?: string }[];
  requests: { id: string; taskId: string; author: ChatPerson; helper: ChatPerson }[];
}

export interface Comment {
  mentions?: ChatPerson[];
  helper?: ChatPerson | null;
  resolvedAt?: string | null;
  reactions?: { emoji: string; user: ChatPerson }[];
  file?: ChatFile | null;
  replyToId?: string | null;
  id: string;
  body: string;
  author: User;
  createdAt: string;
}

export interface Activity {
  id: string;
  action: string;
  actor: User;
  metadata?: Record<string, unknown> | null;
  createdAt: string;
}

export interface Permissions {
  canComment: boolean;
  canEdit: boolean;
  canDelete: boolean;
  canAssign: boolean;
  canManageGrants: boolean;
  canChangeStatus: boolean;
  allowedStatuses: TaskStatus[];
  isAssignee: boolean;
}

export interface Task {
  id: string;
  title: string;
  description?: string | null;
  priority: TaskPriority;
  status: TaskStatus;
  startDate?: string | null;
  dueDate?: string | null;
  completedAt?: string | null;
  category?: Category | null;
  department?: DepartmentBrief | null;
  project?: ProjectBrief | null;
  createdBy: User;
  assignments: Assignment[];
  editGrants?: EditGrant[];
  attachments?: Attachment[];
  comments?: Comment[];
  activityLogs?: Activity[];
  _count?: { comments: number; attachments: number };
  permissions?: Permissions;
  createdAt: string;
  updatedAt: string;
}

export interface TaskInput {
  title?: string;
  description?: string | null;
  priority?: TaskPriority;
  status?: TaskStatus;
  categoryId?: string | null;
  departmentId?: string | null;
  projectId?: string | null;
  startDate?: string | null;
  dueDate?: string | null;
  assigneeIds?: string[];
  departmentIds?: string[];
  primaryAssigneeId?: string | null;
}

export interface Stats {
  total: number;
  overdue: number;
  dueSoon: number;
  assignedToMe: number;
  createdByMe: number;
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
}

export interface Paginated<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}

export interface AuthResponse {
  accessToken: string;
  user: User;
}

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export interface Invitation {
  id: string;
  email: string;
  role: Role;
  jobTitle?: string | null;
  status: InvitationStatus;
  department?: DepartmentBrief | null;
  invitedBy: Pick<User, 'id' | 'fullName' | 'email' | 'role'>;
  expiresAt: string;
  acceptedAt?: string | null;
  revokedAt?: string | null;
  createdAt: string;
}

export interface CreatedInvitation extends Invitation {
  inviteUrl: string;
  emailDelivered: boolean;
  emailMode?: 'smtp' | 'brevo' | 'console';
}

export interface InvitationPreview {
  project?: { id: string; name: string };
  projectRole?: InviteRole;
  email: string;
  role: Role;
  jobTitle?: string | null;
  department?: DepartmentBrief | null;
  invitedByName: string;
  expiresAt: string;
  status: 'PENDING';
}

export interface CreateInvitationInput {
  email: string;
  role?: Role;
  departmentId?: string | null;
  jobTitle?: string | null;
}

export type NotificationType =
  | 'ASSIGNED'
  | 'STATUS_CHANGED'
  | 'COMMENTED'
  | 'EDIT_GRANTED';

export interface Notification {
  payload?: { commentId?: string } | null;
  id: string;
  type: NotificationType;
  message: string;
  readAt?: string | null;
  createdAt: string;
  actor?: Pick<User, 'id' | 'fullName'> | null;
  task?: { id: string; title: string } | null;
}
