import { EMPTY, filter, exhaustMap, defer, finalize, interval, map, merge, startWith, Subject, takeUntil, timer } from 'rxjs';
import { Injectable } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { SAFE_USER_SELECT } from '../common/prisma-selects';

export interface NotifyInput {
  type: NotificationType;
  taskId: string;
  taskTitle: string;
  actorId: string;
  actorName: string;
  userIds?: string[];
  departmentIds?: string[];
  detail?: string;
  commentId?: string;
  replyAuthorId?: string;
  mentionIds?: string[];
  helperId?: string;
}

@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  // Only send invalidation signals. Message content always goes through the
  // authenticated task API, including after a user's permissions change.
  private readonly connections = new Set<{
    userId: string;
    taskId?: string;
    events: Subject<string>;
  }>();

  stream(userId: string, expiresAt?: number, taskId?: string, sessionId?: string) {
    return defer(() => {
      const events = new Subject<string>();
      const connection = { userId, taskId, events };
      this.connections.add(connection);
      const lifetime = Math.min(900_000, (expiresAt ?? Infinity) - Date.now());
      const revoked = sessionId ? interval(20000).pipe(
        exhaustMap(() => this.prisma.loginSession.findUnique({
          where: { id: sessionId },
          select: { version: true, revokedAt: true, user: { select: { sessionVersion: true, isActive: true } } },
        })),
        filter(s => !s || !!s.revokedAt || !s.user.isActive || s.version !== s.user.sessionVersion),
      ) : EMPTY;
      return merge(events, interval(20000).pipe(map(() => 'ping'))).pipe(
        startWith('ready'),
        map(data => ({ data })),
        takeUntil(merge(revoked, timer(Math.max(0, lifetime)))),
        finalize(() => this.connections.delete(connection)),
      );
    });
  }

  connectedUsers() {
    return [...this.connections].map(c => c.userId);
  }

  refreshProjects(ids: string[]) {
    for (const connection of this.connections) {
      if (ids.includes(connection.userId)) connection.events.next('projects');
    }
  }

  refreshInbox(ids: Set<string>) {
    for (const c of this.connections) {
      if (ids.has(c.userId)) c.events.next('inbox');
    }
  }

  viewers(taskId: string) {
    return [...this.connections].filter(c => c.taskId === taskId).map(c => c.userId);
  }

  refreshChat(taskId: string, viewers: Set<string>, event: 'chat' | 'receipts' | `typing:${string}` = 'chat') {
    for (const c of this.connections) {
      if (c.taskId === taskId && viewers.has(c.userId)) c.events.next(event);
    }
  }

  list(userId: string, limit = 20, unreadOnly = false) {
    return this.prisma.notification.findMany({
      where: { userId, ...(unreadOnly ? { readAt: null } : {}) },
      include: {
        actor: { select: SAFE_USER_SELECT },
        task: { select: { id: true, title: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(limit, 100),
    });
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markRead(userId: string, id: string) {
    await this.prisma.notification.updateMany({
      where: { id, userId },
      data: { readAt: new Date() },
    });
    return { success: true };
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { success: true };
  }

  /**
   * Best-effort fan-out used by the tasks service after a task event commits.
   * Resolves department recipients to active members, de-duplicates, and never
   * notifies the actor who triggered the event.
   */
  async notify(input: NotifyInput) {
    const recipients = await this.prisma.user.findMany({
      where: {
        isActive: true,
        id: { not: input.actorId },
        memberships: { none: { removedAt: { not: null }, project: { tasks: { some: { id: input.taskId } } } } },
        NOT: { mutedEvents: { has: input.type } },
        OR: [
          { id: { in: input.userIds ?? [] } },
          { departmentId: { in: input.departmentIds ?? [] } },
        ],
      },
      select: { id: true },
    });
    if (!recipients.length) return;

    const message = this.buildMessage(input);
    const payload = input.commentId
      ? { commentId: input.commentId }
      : input.detail ? { detail: input.detail } : undefined;
    await this.prisma.notification.createMany({
      data: recipients.map(({ id: userId }) => ({
        userId,
        type: input.type,
        taskId: input.taskId,
        actorId: input.actorId,
        message: userId === input.helperId
          ? `${input.actorName} requested your help on "${input.taskTitle}"`
          : input.mentionIds?.includes(userId)
          ? `${input.actorName} mentioned you on "${input.taskTitle}"`
          : userId === input.replyAuthorId
          ? `${input.actorName} replied to you on "${input.taskTitle}"`
          : message,
        payload,
      })),
    });
    const ids = new Set(recipients.map(r => r.id));
    for (const c of this.connections) {
      if (ids.has(c.userId)) c.events.next(input.type);
    }
  }

  private buildMessage(input: NotifyInput) {
    const title = `"${input.taskTitle}"`;
    switch (input.type) {
      case NotificationType.ASSIGNED:
        return `${input.actorName} assigned you ${title}`;
      case NotificationType.STATUS_CHANGED:
        if (input.detail === 'Changes requested') return `${input.actorName} requested changes on ${title}. See task chat.`;
        if (input.detail === 'Completed') return `${input.actorName} approved ${title}`;
        if (input.detail === 'In review') return `${input.actorName} submitted ${title} for review`;
        return `${input.actorName} moved ${title} to ${input.detail ?? 'a new status'}`;
      case NotificationType.COMMENTED:
        return `${input.actorName} commented on ${title}`;
      case NotificationType.EDIT_GRANTED:
        return `${input.actorName} gave you edit access to ${title}`;
      default:
        return `${input.actorName} updated ${title}`;
    }
  }
}