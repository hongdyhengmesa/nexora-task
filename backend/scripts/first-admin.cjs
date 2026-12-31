const { PrismaClient } = require('@prisma/client');
const { randomBytes } = require('node:crypto');
const { isEmail, isFQDN } = require('class-validator');
const bcrypt = require('bcrypt');

function frontendOrigin(value) {
  const invalid = new Error('Check FRONTEND_URL (DOMAIN in Docker Compose). Use the public HTTPS site URL without a page path, query or fragment.');
  const raw = value?.trim();
  if (!raw || !/^https:\/\/[^/?#\\\s@]+\/*$/i.test(raw)) throw invalid;
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw invalid;
  }
  if (!isFQDN(url.hostname) || url.hostname.endsWith('.local')) throw invalid;
  return url.origin;
}

async function initialize(db, env) {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase();
  if (!isEmail(email)) throw new Error('Check ADMIN_EMAIL. Enter one email address without quotes or a display name.');
  frontendOrigin(env.FRONTEND_URL);
  if (![env.JWT_SECRET, env.RESET_CODE_SECRET].every(s => s?.length >= 32) ||
      env.JWT_SECRET === env.RESET_CODE_SECRET) {
    throw new Error('Set separate random JWT and reset secrets of at least 32 characters');
  }
  if (await db.user.count()) return;
  // The administrator uses Forgot password to set their first password.
  await db.user.create({ data: {
    email, fullName: 'Nexora Admin', role: 'ADMIN',
    passwordHash: await bcrypt.hash(randomBytes(32).toString('hex'), 10),
  } });
  console.log('First administrator created. Use Forgot password to sign in.');
}

if (require.main === module && process.argv[2] === '--origin') {
  try {
    console.log(frontendOrigin(process.env.FRONTEND_URL || process.env.RENDER_EXTERNAL_URL));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
} else if (require.main === module) {
  const db = new PrismaClient();
  initialize(db, process.env).catch(error => {
    console.error(error.constructor === Error ? error.message : 'Could not initialize administrator');
    process.exitCode = 1;
  }).finally(() => db.$disconnect());
}
module.exports = { initialize, frontendOrigin };
