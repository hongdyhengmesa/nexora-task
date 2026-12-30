const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ProjectsService } = require('../src/projects/projects.service');
const { taskVisibility } = require('../src/common/task-visibility');

const actor = { id: 'member', role: 'EMPLOYEE', departmentId: 'ops', managedDepartmentIds: [] };
const lead = { id: 'lead', fullName: 'Project lead' };
const team = { id: 'ops', name: 'Operations' };
const assignments = [
  { user: lead },
  { user: { id: actor.id, fullName: 'Team member' } },
  { department: team },
];
const project = {
  id: 'p', departmentId: team.id, manager: lead,
  tasks: ['TODO', 'COMPLETED', 'CANCELLED'].map(status => ({ status, assignments })),
};

test('project cards and project detail use the same visible tasks and distinct members', async () => {
  function checkSelection({ include }) {
    assert.deepEqual(include.tasks.where, { ...taskVisibility(actor), deletedAt: null });
    return project;
  }
  const service = new ProjectsService({ project: {
    findMany: args => [checkSelection(args)], findUnique: checkSelection,
  } });
  const [card] = await service.findAll({}, actor);
  assert.deepEqual(card, await service.findOne('p', actor));
  assert.deepEqual(card.byStatus, { TODO: 1, COMPLETED: 1, CANCELLED: 1 });
  assert.equal(card._count.tasks, 3);
  assert.deepEqual(card.members.map(person => person.id), ['lead', 'member']);
  assert.deepEqual(card.teams, [team]);
  assert.equal('tasks' in card, false);
});

test('sidebar queries retain department limits and skip task details', async () => {
  const service = new ProjectsService({ project: { findMany: args => args } });
  const query = await service.findAll({ view: 'brief' }, actor);
  assert.deepEqual(query.where.departmentId.in, ['ops']);
  assert.deepEqual(query.select, { id: true, name: true, departmentId: true });
  assert.equal(query.include, undefined);
});

test('an employee cannot open another department’s project', async () => {
  const service = new ProjectsService({ project: { findUnique: () => project } });
  await assert.rejects(service.findOne('p', { ...actor, departmentId: 'other' }),
    error => error.getStatus() === 403);
});

const { projectAccess } = require('../src/common/project-access');
const { TaskPermissionsService } = require('../src/tasks/task-permissions.service');

test('project review is scoped and only owners can delete projects', () => {
  const permissions = new TaskPermissionsService();
  const participant = role => ({ ...actor, departmentId: 'other', memberships: [{ projectId: project.id, role }] });
  const work = { projectId: project.id, departmentId: team.id, status: 'IN_REVIEW',
    createdById: lead.id, assignments: [], editGrants: [] };
  const manager = participant('MANAGER');
  assert.equal(projectAccess(manager, project).canDelete, false);
  assert.equal(projectAccess(participant('OWNER'), project).canDelete, true);
  assert.ok(permissions.snapshot(manager, work).allowedStatuses.includes('COMPLETED'));
  assert.equal(permissions.canAssign(manager, { ...work, projectId: 'elsewhere' }), false);
  const assigned = { ...work, assignments: [{ userId: actor.id }], editGrants: [{ userId: actor.id }] };
  const member = participant('MEMBER');
  assert.equal(permissions.canEdit(member, work), false);
  assert.equal(permissions.canEdit(member, assigned), true);
  assert.equal(permissions.canAssign(member, assigned), false);
  assert.deepEqual(permissions.allowedStatuses(member, assigned), []);
  const viewer = participant('VIEWER');
  assert.equal(permissions.canView(viewer, assigned), true);
  assert.equal(permissions.canEdit(viewer, assigned), false);
  assert.equal(permissions.snapshot(viewer, assigned).canComment, false);
  member.memberships[0].removedAt = new Date();
  assert.equal(permissions.canView(member, assigned), false);
  assert.equal(projectAccess(member, project).canView, false);
});
