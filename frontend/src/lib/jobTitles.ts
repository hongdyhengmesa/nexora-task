/** Fallback suggested job titles (specialties) grouped by department.
 * A department's own `jobTitles` takes precedence when configured.
 * These are suggestions for `User.jobTitle`, not permission roles — `Role`
 * stays ADMIN / MANAGER / EMPLOYEE.
 */

const IT_TITLES = [
  'Frontend Developer',
  'Backend Developer',
  'Full-Stack Developer',
  'Mobile Developer',
  'QA Engineer',
  'DevOps Engineer',
  'UI/UX Designer',
  'IT Support Specialist',
  'Systems Administrator',
  'Tech Lead',
];

const ENGINEERING_TITLES = [
  'Frontend Engineer',
  'Backend Engineer',
  'Full-Stack Engineer',
  'Platform Engineer',
  'QA Engineer',
  'DevOps Engineer',
  'Engineering Manager',
];

const MARKETING_TITLES = [
  'Marketing Manager',
  'Content Strategist',
  'Brand Designer',
  'Growth Specialist',
  'Social Media Specialist',
  'SEO Specialist',
];

const OPERATIONS_TITLES = [
  'Operations Manager',
  'Project Coordinator',
  'HR Specialist',
  'Finance Analyst',
  'Office Administrator',
];

const GENERAL_TITLES = [
  'Frontend Developer',
  'Backend Developer',
  'Full-Stack Developer',
  'QA Engineer',
  'DevOps Engineer',
  'UI/UX Designer',
  'Project Manager',
  'Business Analyst',
  'Operations Specialist',
];

const BY_CODE: Record<string, string[]> = {
  IT: IT_TITLES,
  ENG: ENGINEERING_TITLES,
  MKT: MARKETING_TITLES,
  OPS: OPERATIONS_TITLES,
};

const BY_NAME: Record<string, string[]> = {
  it: IT_TITLES,
  'information technology': IT_TITLES,
  engineering: ENGINEERING_TITLES,
  marketing: MARKETING_TITLES,
  operations: OPERATIONS_TITLES,
};

export function jobTitlesForDepartment(
  department?:
    | Pick<{ code: string; name: string; jobTitles?: string[] }, 'code' | 'name' | 'jobTitles'>
    | null,
): string[] {
  if (!department) return GENERAL_TITLES;

  const configured = department.jobTitles
    ?.map((title) => title.trim())
    .filter(Boolean);
  if (configured?.length) return configured;

  const code = department.code.trim().toUpperCase();
  if (BY_CODE[code]) return BY_CODE[code];
  if (code.startsWith('IT')) return IT_TITLES;

  const name = department.name.trim().toLowerCase();
  if (BY_NAME[name]) return BY_NAME[name];

  return GENERAL_TITLES;
}
