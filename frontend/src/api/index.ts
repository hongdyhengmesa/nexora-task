import axios from 'axios';
import type {
  AuthResponse,
  Participant,
  Inbox,
  Category,
  Comment,
  CreateInvitationInput,
  CreatedInvitation,
  Department,
  Invitation,
  InvitationPreview,
  Notification,
  Paginated,
  Project,
  ProjectBrief,
  ProjectInvitation,
  InviteRole,
  ProjectInput,
  Stats,
  Task,
  TaskInput,
  TaskStatus,
  User,
} from './types';

export const TOKEN_KEY = 'tf_token';

// Both the Render origin and the full API URL are valid deployment settings.
const configuredBase = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
export const API_BASE = /^https?:\/\/[^/]+$/i.test(configuredBase)
  ? configuredBase + '/api'
  : configuredBase || '/api';

export const api = axios.create({ baseURL: API_BASE });

api.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (['/auth/login', '/auth/register', '/auth/accept-invite'].includes(config.url || '') && crypto.randomUUID) {
    const device = localStorage.getItem('nexora.device') || crypto.randomUUID();
    localStorage.setItem('nexora.device', device);
    config.headers['X-Nexora-Device'] = device;
  }
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (res) => res,
  (error) => {
    if (error?.response?.status === 401) {
      localStorage.removeItem(TOKEN_KEY);
      if (window.location.pathname !== '/login') {
        window.location.assign('/login');
      }
    }
    return Promise.reject(error);
  },
);

export function apiError(error: unknown, fallback = 'Something went wrong') {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message;
    if (Array.isArray(message)) return message.join(', ');
    if (typeof message === 'string') return message;
  }
  return fallback;
}

export const AuthApi = {
  forgotPassword: (email: string) => api.post('/auth/forgot-password', { email }),
  verifyResetCode: (email: string, code: string) =>
    api.post<{ resetToken: string }>('/auth/verify-reset-code', { email, code }).then(r => r.data),
  resetPassword: (email: string, resetToken: string, newPassword: string) =>
    api.post('/auth/reset-password', { email, resetToken, newPassword }),
  login: (email: string, password: string, factor?: string) =>
    api.post<AuthResponse | { requiresFactor: true }>('/auth/login', { email, password, factor }).then((r) => r.data),
  register: (input: {
    fullName: string;
    email: string;
    password: string;
  }) => api.post<AuthResponse>('/auth/register', input).then((r) => r.data),
  acceptInvite: (input: {
    token: string;
    fullName: string;
    password: string;
  }) =>
    api
      .post<AuthResponse>('/auth/accept-invite', input)
      .then((r) => r.data),
  me: () => api.get<User>('/auth/me').then((r) => r.data),
};

export const InvitationsApi = {
  list: () => api.get<Invitation[]>('/invitations').then((r) => r.data),
  create: (input: CreateInvitationInput) =>
    api.post<CreatedInvitation>('/invitations', input).then((r) => r.data),
  resend: (id: string) =>
    api
      .post<CreatedInvitation>(`/invitations/${id}/resend`)
      .then((r) => r.data),
  revoke: (id: string) =>
    api.delete<Invitation>(`/invitations/${id}`).then((r) => r.data),
  verify: (token: string) =>
    api
      .get<InvitationPreview>('/invitations/verify', { params: { token } })
      .then((r) => r.data),
};

export interface TaskFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  priority?: string;
  categoryId?: string;
  departmentId?: string;
  projectId?: string;
  scope?: string;
  overdue?: boolean;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
}

export type ChatReader = Pick<User, 'id' | 'fullName' | 'avatarUrl'> & {
  chatReceipts: { commentId: string; deliveredAt: string; seenAt: string | null }[];
};

export const TasksApi = {
  inbox: () => api.get<Inbox>('/tasks/inbox').then(r => r.data),
  participants: (id: string) => api.get<Participant[]>(`/tasks/${id}/participants`).then(r => r.data),
  typing: (id: string, state: 'start' | 'stop') => api.post(`/tasks/${id}/typing`, { state }),
  react: (id: string, message: string, emoji: string) =>
    api.post(`/tasks/${id}/comments/${message}/reaction`, { emoji }),
  resolveHelp: (id: string, message: string) =>
    api.post(`/tasks/${id}/comments/${message}/resolve`),
  receipts: (id: string) =>
    api.get<ChatReader[]>(`/tasks/${id}/receipts`).then(r => r.data),
  acknowledge: (id: string, commentIds: string[], status: 'delivered' | 'seen') =>
    api.post(`/tasks/${id}/receipts`, { commentIds, status }),
  list: (params: TaskFilters) =>
    api.get<Paginated<Task>>('/tasks', { params }).then((r) => r.data),
  stats: () => api.get<Stats>('/tasks/stats').then((r) => r.data),
  get: (id: string) => api.get<Task>(`/tasks/${id}`).then((r) => r.data),
  create: (input: TaskInput) =>
    api.post<Task>('/tasks', input).then((r) => r.data),
  update: (id: string, input: TaskInput) =>
    api.patch<Task>(`/tasks/${id}`, input).then((r) => r.data),
  remove: (id: string) => api.delete(`/tasks/${id}`).then((r) => r.data),
  setStatus: (id: string, status: TaskStatus, feedback?: string) =>
    api.patch<Task>(`/tasks/${id}/status`, { status, feedback }).then((r) => r.data),
  assign: (id: string, input: TaskInput & { replace?: boolean }) =>
    api.post<Task>(`/tasks/${id}/assignments`, input).then((r) => r.data),
  addComment: (id: string, body: string, replyToId?: string, file?: File,
    mentionIds?: string, helperId?: string) => {
    const url = `/tasks/${id}/comments`;
    if (!file) return api.post<Comment>(url, { body, replyToId, mentionIds, helperId }).then(r => r.data);
    const form = new FormData();
    if (body) form.append('body', body);
    if (mentionIds) form.append('mentionIds', mentionIds);
    if (helperId) form.append('helperId', helperId);
    if (replyToId) form.append('replyToId', replyToId);
    form.append('file', file);
    return api.post<Comment>(url, form).then(r => r.data);
  },
  chatFile: (taskId: string, commentId: string) =>
    api.get<Blob>(`/tasks/${taskId}/comments/${commentId}/file`, { responseType: 'blob' })
      .then(r => r.data),
  grantEdit: (id: string, userId: string) =>
    api.post(`/tasks/${id}/edit-grants`, { userId }).then((r) => r.data),
  revokeEdit: (id: string, userId: string) =>
    api.delete(`/tasks/${id}/edit-grants/${userId}`).then((r) => r.data),
  uploadAttachment: (id: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return api
      .post(`/tasks/${id}/attachments`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
      })
      .then((r) => r.data);
  },
  downloadAttachment: (id: string) =>
    api.get<Blob>(`/attachments/${id}/download`, { responseType: 'blob' }).then(r => r.data),
  removeAttachment: (attachmentId: string) =>
    api.delete(`/attachments/${attachmentId}`).then((r) => r.data),
};

export type UserUpdate = Partial<Pick<User,
  'fullName' | 'jobTitle' | 'departmentId' | 'role' | 'isActive' |
  'email' | 'phone' | 'avatarUrl' | 'accent' | 'mutedEvents'
>> & { password?: string; currentPassword?: string };

export const UsersApi = {
  update: (id: string, input: UserUpdate) =>
    api.patch<User>(`/users/${id}`, input).then((r) => r.data),
  deactivate: (id: string) => api.delete<User>(`/users/${id}`).then((r) => r.data),
  list: (params?: { role?: string; departmentId?: string; q?: string }) =>
    api.get<User[]>('/users', { params }).then((r) => r.data),
};

export interface DepartmentInput {
  name: string;
  code: string;
  description?: string | null;
  managerId?: string | null;
  jobTitles?: string[];
}

export const DepartmentsApi = {
  list: () => api.get<Department[]>('/departments').then((r) => r.data),
  get: (id: string) => api.get<Department>(`/departments/${id}`).then((r) => r.data),
  create: (input: DepartmentInput) =>
    api.post<Department>('/departments', input).then((r) => r.data),
  update: (id: string, input: Partial<DepartmentInput>) =>
    api.patch<Department>(`/departments/${id}`, input).then((r) => r.data),
  remove: (id: string) => api.delete(`/departments/${id}`).then((r) => r.data),
};

export const ProjectsApi = {
  invitations: () => api.get<ProjectInvitation[]>('/project-invitations').then(r => r.data),
  respond: (id: string, decision: 'accept' | 'decline') =>
    api.post<{ projectId: string; accepted: boolean }>(`/project-invitations/${id}/respond`, { decision }).then(r => r.data),
  invite: (id: string, email: string, role: InviteRole) =>
    api.post<{ email: string; inviteUrl: string; inApp: boolean; emailDelivered: boolean }>(
      `/projects/${id}/invitations`, { email, role }).then(r => r.data),
  revoke: (id: string, inviteId: string) => api.delete(`/projects/${id}/invitations/${inviteId}`),
  changeMember: (id: string, userId: string, role: InviteRole | null) => {
    const path = `/projects/${id}/members/${userId}`;
    return role ? api.patch(path, { role }) : api.delete(path);
  },
  brief: () => api.get<ProjectBrief[]>('/projects', { params: { view: 'brief' } }).then(r => r.data),
  list: (params?: { departmentId?: string; search?: string }) =>
    api.get<Project[]>('/projects', { params }).then((r) => r.data),
  get: (id: string) => api.get<Project>(`/projects/${id}`).then((r) => r.data),
  create: (input: ProjectInput) =>
    api.post<Project>('/projects', input).then((r) => r.data),
  update: (id: string, input: Partial<ProjectInput>) =>
    api.patch<Project>(`/projects/${id}`, input).then((r) => r.data),
  remove: (id: string) => api.delete(`/projects/${id}`).then((r) => r.data),
};

export const NotificationsApi = {
  list: (params?: { limit?: number; unreadOnly?: boolean }) =>
    api
      .get<Notification[]>('/notifications', { params })
      .then((r) => r.data),
  unreadCount: () =>
    api
      .get<{ count: number }>('/notifications/unread-count')
      .then((r) => r.data.count),
  markRead: (id: string) =>
    api.post(`/notifications/${id}/read`).then((r) => r.data),
  markAllRead: () => api.post('/notifications/read-all').then((r) => r.data),
};

export const CategoriesApi = {
  list: () => api.get<Category[]>('/categories').then((r) => r.data),
  create: (input: { name: string; color?: string; description?: string }) =>
    api.post<Category>('/categories', input).then((r) => r.data),
  update: (id: string, input: Partial<Category>) =>
    api.patch<Category>(`/categories/${id}`, input).then((r) => r.data),
  remove: (id: string) => api.delete(`/categories/${id}`).then((r) => r.data),
};

export default api;

const backgroundPath = '/users/me/background';
export const BackgroundApi = {
  get: () => api.get<{ image: string | null }>(backgroundPath).then(r => r.data),
  upload: (image: Blob) => {
    const body = new FormData();
    body.append('file', image, 'background.jpg');
    return api.put(backgroundPath, body);
  },
  remove: () => api.delete(backgroundPath),
};
