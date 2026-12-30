// Run from backend with node --test -r ts-node/register test/workflow.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { TaskPermissionsService } = require('../src/tasks/task-permissions.service');
const { TasksService } = require('../src/tasks/tasks.service');

const permissions = new TaskPermissionsService();
const employee = { id: 'member', role: 'EMPLOYEE', departmentId: 'ops', managedDepartmentIds: [] };
const manager = { id: 'lead', role: 'MANAGER', departmentId: null, managedDepartmentIds: ['ops'] };
const admin = { id: 'admin', role: 'ADMIN', departmentId: null, managedDepartmentIds: [] };
const task = {
  id: 'task', createdById: 'creator', departmentId: 'ops',
  assignments: [{ userId: employee.id, departmentId: null }],
  editGrants: [], status: 'IN_REVIEW',
};

test('only administrators and responsible managers can decide a review', () => {
  const decisions = ['COMPLETED', 'IN_PROGRESS'];
  assert.deepEqual(permissions.allowedStatuses(manager, task), decisions);
  assert.deepEqual(permissions.allowedStatuses(admin, task), decisions);
  assert.deepEqual(permissions.allowedStatuses({ ...manager, managedDepartmentIds: [] }, task), []);
  assert.deepEqual(permissions.allowedStatuses(employee, task), []);
  assert.deepEqual(permissions.allowedStatuses(employee, { ...task, editGrants: [{ userId: employee.id }] }), []);
});

test('assignees can progress work but cannot skip review or reopen a decision', () => {
  for (const status of ['TODO', 'BLOCKED', 'IN_PROGRESS', 'IN_REVIEW', 'COMPLETED', 'CANCELLED']) {
    const actions = permissions.allowedStatuses(employee, { ...task, status });
    assert.equal(actions.includes('IN_REVIEW'), status === 'IN_PROGRESS');
    assert(!actions.includes('COMPLETED') && !actions.includes('CANCELLED'));
    if (['COMPLETED', 'CANCELLED', 'IN_REVIEW'].includes(status)) assert.deepEqual(actions, []);
  }
  assert.deepEqual(permissions.allowedStatuses(admin, { ...task, status: 'COMPLETED' }), ['TODO']);
});

test('a former manager cannot use former department authority as an employee', () => {
  const demoted = { ...manager, role: 'EMPLOYEE' };
  const departmentTask = { ...task, assignments: [{ departmentId: 'ops', userId: null }] };
  assert(!permissions.canView(demoted, departmentTask));
  assert(!permissions.canAssign(demoted, { ...task, createdById: demoted.id }));
});

test('requests for changes require feedback and concurrent decisions cannot overwrite a review', async () => {
  const db = {
    task: { findFirst: async () => task, updateMany: async () => ({ count: 0 }) },
    $transaction: async run => run(db),
  };
  const service = new TasksService(db, permissions, {});
  await assert.rejects(service.changeStatus(task.id, 'IN_PROGRESS', manager, '   '), { status: 400 });
  await assert.rejects(service.changeStatus(task.id, 'COMPLETED', manager), { status: 409 });
  await assert.rejects(service.changeStatus(task.id, 'COMPLETED', employee), { status: 403 });
});

test('receipt details are private to each sender and require current task access', async () => {
  const db = {
    task: { findFirst: async () => task },
    user: { findMany: async query => query },
  };
  const service = new TasksService(db, permissions, {});
  const query = await service.receipts(task.id, manager);
  const filter = { comment: { taskId: task.id, authorId: manager.id } };
  assert.deepEqual(query.where.chatReceipts.some, filter);
  assert.deepEqual(query.select.chatReceipts.where, filter);

  const outsider = { ...employee, id: 'other', departmentId: null };
  await assert.rejects(service.receipts(task.id, outsider), { status: 403 });
  await assert.rejects(service.acknowledge(task.id, { commentIds: ['a'], status: 'seen' }, outsider), { status: 403 });
});

test('a batch containing an outgoing or unrelated message is rejected before writing receipts', async () => {
  const db = {
    task: { findFirst: async () => task },
    taskComment: { findMany: async ({ where }) => {
      assert.equal(where.taskId, task.id);
      assert.deepEqual(where.authorId, { not: employee.id });
      return [{ id: 'a', authorId: manager.id }];
    } },
  };
  const service = new TasksService(db, permissions, {});
  const batch = { commentIds: ['a', 'b'], status: 'delivered' };
  await assert.rejects(service.acknowledge(task.id, batch, employee), { status: 400 });
});

test('chat rejects invalid mention targets and help requests before saving messages', async () => {
  const db = {
    task: { findFirst: async () => task },
    user: { findMany: async () => [{ ...employee, fullName: 'Member', memberships: [], managedDepartments: [] }] },
  };
  const service = new TasksService(db, permissions, {});
  const post = (mentions, helper) => service.addComment(task.id, 'Question', manager, undefined, undefined, mentions, helper);
  await assert.rejects(post('unknown'), { status: 400 });
  await assert.rejects(post(employee.id, employee.id), { status: 400 });
});

test('task access alone does not authorize resolving a teammate’s request', async () => {
  const db = {
    task: { findFirst: async () => task },
    taskComment: { findFirst: async () => ({ authorId: 'colleague', helperId: manager.id }) },
  };
  const service = new TasksService(db, permissions, {});
  await assert.rejects(service.resolveHelp(task.id, 'request', employee), { status: 403 });
});

test('chat features require current access, and reactions cannot cross tasks', async () => {
  const db = {
    task: { findFirst: async () => task },
    taskComment: { findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: 'elsewhere', taskId: task.id });
      return null;
    } },
  };
  const service = new TasksService(db, permissions, {});
  const outsider = { ...employee, id: 'other', departmentId: null };
  await assert.rejects(service.participants(task.id, outsider), { status: 403 });
  await assert.rejects(service.typing(task.id, outsider, 'start'), { status: 403 });
  await assert.rejects(service.resolveHelp(task.id, 'request', outsider), { status: 403 });
  await assert.rejects(service.react(task.id, 'elsewhere', '👍', employee), { status: 404 });
});
