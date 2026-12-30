/**
 * Seed script — idempotent.
 * Re-running updates demo users/departments/categories, and only creates demo
 * tasks when the tasks table is empty.
 */
import {
  ActivityAction,
  AssignmentType,
  PrismaClient,
  Role,
  TaskPriority,
  TaskStatus,
} from '@prisma/client';
import * as bcrypt from 'bcrypt';

const prisma = new PrismaClient();
const PASSWORD = 'Password123!';

const days = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  d.setHours(17, 0, 0, 0);
  return d;
};

async function main() {
  if (process.argv.includes('--if-empty') && await prisma.user.findFirst({ select: { id: true } })) {
    console.log('Existing accounts found. Skipping demo seed.');
    return;
  }

  const passwordHash = await bcrypt.hash(PASSWORD, 10);

  // 1. Departments (managers wired after users exist)
  const departmentSeed = [
    {
      name: 'Engineering',
      code: 'ENG',
      description: 'Product & platform engineering',
      jobTitles: [
        'Frontend Engineer',
        'Backend Engineer',
        'Full-Stack Engineer',
        'Platform Engineer',
        'QA Engineer',
        'DevOps Engineer',
        'Engineering Manager',
      ],
    },
    {
      name: 'Marketing',
      code: 'MKT',
      description: 'Growth, brand and communications',
      jobTitles: [
        'Marketing Manager',
        'Content Strategist',
        'Brand Designer',
        'Growth Specialist',
        'SEO Specialist',
      ],
    },
    {
      name: 'Operations',
      code: 'OPS',
      description: 'People, process and facilities',
      jobTitles: [
        'Operations Manager',
        'Project Coordinator',
        'HR Specialist',
        'Finance Analyst',
        'Office Administrator',
      ],
    },
  ];
  for (const dept of departmentSeed) {
    await prisma.department.upsert({
      where: { code: dept.code },
      create: dept,
      update: { name: dept.name, description: dept.description, jobTitles: dept.jobTitles },
    });
  }
  const departments = await prisma.department.findMany();
  const dept = (code: string) => departments.find((d) => d.code === code)!;

  // 2. Users
  const userSeed = [
    {
      email: 'admin@taskflow.dev',
      fullName: 'Avery Admin',
      role: Role.ADMIN,
      departmentId: null,
      jobTitle: 'Workspace Administrator',
    },
    {
      email: 'manager@taskflow.dev',
      fullName: 'Morgan Manager',
      role: Role.MANAGER,
      departmentId: dept('ENG').id,
      jobTitle: 'Engineering Manager',
    },
    {
      email: 'employee@taskflow.dev',
      fullName: 'Elliot Employee',
      role: Role.EMPLOYEE,
      departmentId: dept('ENG').id,
      jobTitle: 'Backend Engineer',
    },
    {
      email: 'sarah@taskflow.dev',
      fullName: 'Sarah Chen',
      role: Role.EMPLOYEE,
      departmentId: dept('ENG').id,
      jobTitle: 'Product Designer',
    },
    {
      email: 'mike@taskflow.dev',
      fullName: 'Mike Rivera',
      role: Role.MANAGER,
      departmentId: dept('MKT').id,
      jobTitle: 'Marketing Manager',
    },
    {
      email: 'lisa@taskflow.dev',
      fullName: 'Lisa Park',
      role: Role.EMPLOYEE,
      departmentId: dept('MKT').id,
      jobTitle: 'Content Strategist',
    },
    {
      email: 'olivia@taskflow.dev',
      fullName: 'Olivia Ops',
      role: Role.MANAGER,
      departmentId: dept('OPS').id,
      jobTitle: 'Operations Manager',
    },
  ];

  for (const u of userSeed) {
    await prisma.user.upsert({
      where: { email: u.email },
      create: { ...u, passwordHash },
      update: {
        fullName: u.fullName,
        role: u.role,
        departmentId: u.departmentId,
        jobTitle: u.jobTitle,
        isActive: true,
      },
    });
  }

  const users = await prisma.user.findMany();
  const user = (email: string) => users.find((u) => u.email === email)!;

  // 3. Wire department managers
  await prisma.department.update({
    where: { id: dept('ENG').id },
    data: { managerId: user('manager@taskflow.dev').id },
  });
  await prisma.department.update({
    where: { id: dept('MKT').id },
    data: { managerId: user('mike@taskflow.dev').id },
  });
  await prisma.department.update({
    where: { id: dept('OPS').id },
    data: { managerId: user('olivia@taskflow.dev').id },
  });

  // 4. Categories
  const categorySeed = [
    { name: 'Development', color: '#6366f1', description: 'Engineering work' },
    { name: 'Design', color: '#ec4899', description: 'UX and visual design' },
    { name: 'Marketing', color: '#f59e0b', description: 'Campaigns and content' },
    { name: 'Operations', color: '#10b981', description: 'Internal operations' },
    { name: 'Bug', color: '#ef4444', description: 'Defects and incidents' },
  ];
  for (const c of categorySeed) {
    await prisma.taskCategory.upsert({
      where: { name: c.name },
      create: { ...c, createdById: user('admin@taskflow.dev').id },
      update: { color: c.color, description: c.description },
    });
  }
  const categories = await prisma.taskCategory.findMany();
  const category = (name: string) => categories.find((c) => c.name === name)!;

  // 5. Demo tasks (only when empty)
  const existingTasks = await prisma.task.count();
  if (existingTasks > 0) {
    console.log(`Skipping task seed — ${existingTasks} tasks already exist.`);
    return;
  }

  const manager = user('manager@taskflow.dev').id;
  const employee = user('employee@taskflow.dev').id;
  const sarah = user('sarah@taskflow.dev').id;
  const mike = user('mike@taskflow.dev').id;
  const lisa = user('lisa@taskflow.dev').id;
  const olivia = user('olivia@taskflow.dev').id;

  type TaskSeed = {
    title: string;
    description: string;
    priority: TaskPriority;
    status: TaskStatus;
    categoryId: string;
    departmentId: string;
    createdById: string;
    startDate: Date;
    dueDate: Date;
    assignees?: string[];
    departments?: string[];
    primary?: string;
    editGrantTo?: string;
    comments?: { authorId: string; body: string }[];
  };

  const tasks: TaskSeed[] = [
    {
      title: 'Release v1.0 of the customer portal',
      description:
        'Coordinate the final QA pass, changelog and deployment of the customer portal v1.0.',
      priority: TaskPriority.HIGH,
      status: TaskStatus.IN_PROGRESS,
      categoryId: category('Development').id,
      departmentId: dept('ENG').id,
      createdById: manager,
      startDate: days(-3),
      dueDate: days(5),
      assignees: [employee],
      primary: employee,
      comments: [
        {
          authorId: employee,
          body: 'QA passed on staging. Waiting on the final changelog.',
        },
      ],
    },
    {
      title: 'Design onboarding screens',
      description:
        'Create high-fidelity screens for the 3-step onboarding flow and hand off to engineering.',
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.TODO,
      categoryId: category('Design').id,
      departmentId: dept('ENG').id,
      createdById: manager,
      startDate: days(1),
      dueDate: days(10),
      assignees: [sarah],
      primary: sarah,
    },
    {
      title: 'Q1 social media campaign',
      description:
        'Plan and schedule the Q1 campaign across LinkedIn and X. Include copy and creatives.',
      priority: TaskPriority.HIGH,
      status: TaskStatus.TODO,
      categoryId: category('Marketing').id,
      departmentId: dept('MKT').id,
      createdById: mike,
      startDate: days(0),
      dueDate: days(14),
      assignees: [lisa],
      primary: lisa,
      editGrantTo: lisa,
    },
    {
      title: 'Fix login timeout bug',
      description:
        'Users are logged out after 5 minutes instead of the configured 24 hours. Investigate token refresh.',
      priority: TaskPriority.URGENT,
      status: TaskStatus.IN_PROGRESS,
      categoryId: category('Bug').id,
      departmentId: dept('ENG').id,
      createdById: manager,
      startDate: days(-1),
      dueDate: days(1),
      assignees: [employee, sarah],
      primary: employee,
    },
    {
      title: 'Update employee handbook',
      description:
        'Refresh the remote-work and expenses sections of the employee handbook.',
      priority: TaskPriority.LOW,
      status: TaskStatus.COMPLETED,
      categoryId: category('Operations').id,
      departmentId: dept('OPS').id,
      createdById: olivia,
      startDate: days(-10),
      dueDate: days(-2),
      departments: [dept('OPS').id],
    },
    {
      title: 'Inventory vendor review',
      description:
        'Review current vendor contracts and flag renewals due this quarter.',
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.BLOCKED,
      categoryId: category('Operations').id,
      departmentId: dept('OPS').id,
      createdById: olivia,
      startDate: days(-2),
      dueDate: days(3),
      departments: [dept('OPS').id],
      comments: [
        {
          authorId: olivia,
          body: 'Blocked pending finance sign-off on the new vendor list.',
        },
      ],
    },
    {
      title: 'Landing page copywriting',
      description:
        'Write hero, feature and CTA copy for the new landing page. Two review rounds.',
      priority: TaskPriority.MEDIUM,
      status: TaskStatus.IN_REVIEW,
      categoryId: category('Marketing').id,
      departmentId: dept('MKT').id,
      createdById: mike,
      startDate: days(-4),
      dueDate: days(4),
      assignees: [lisa],
      primary: lisa,
      editGrantTo: lisa,
    },
  ];

  for (const t of tasks) {
    const task = await prisma.task.create({
      data: {
        title: t.title,
        description: t.description,
        priority: t.priority,
        status: t.status,
        completedAt: t.status === TaskStatus.COMPLETED ? new Date() : null,
        startDate: t.startDate,
        dueDate: t.dueDate,
        categoryId: t.categoryId,
        departmentId: t.departmentId,
        createdById: t.createdById,
      },
    });

    for (const userId of t.assignees ?? []) {
      await prisma.taskAssignment.create({
        data: {
          taskId: task.id,
          type: AssignmentType.USER,
          userId,
          isPrimary: t.primary
            ? userId === t.primary
            : (t.assignees ?? []).length === 1,
          assignedById: t.createdById,
        },
      });
    }
    for (const departmentId of t.departments ?? []) {
      await prisma.taskAssignment.create({
        data: {
          taskId: task.id,
          type: AssignmentType.DEPARTMENT,
          departmentId,
          isPrimary: false,
          assignedById: t.createdById,
        },
      });
    }

    await prisma.taskActivityLog.create({
      data: {
        taskId: task.id,
        actorId: t.createdById,
        action: ActivityAction.CREATED,
        metadata: { title: task.title },
      },
    });

    for (const c of t.comments ?? []) {
      await prisma.taskComment.create({
        data: { taskId: task.id, authorId: c.authorId, body: c.body },
      });
      await prisma.taskActivityLog.create({
        data: {
          taskId: task.id,
          actorId: c.authorId,
          action: ActivityAction.COMMENTED,
        },
      });
    }

    if (t.editGrantTo) {
      await prisma.taskEditGrant.create({
        data: {
          taskId: task.id,
          userId: t.editGrantTo,
          grantedById: t.createdById,
        },
      });
    }
  }

  console.log('Seed complete.');
  console.log('Demo accounts (password for all: Password123!):');
  console.log('  admin@taskflow.dev     (ADMIN)');
  console.log('  manager@taskflow.dev   (MANAGER, Engineering)');
  console.log('  employee@taskflow.dev  (EMPLOYEE, Engineering)');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
