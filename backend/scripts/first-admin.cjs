const { PrismaClient } = require('@prisma/client');
const { randomBytes } = require('node:crypto');
const { isEmail, isFQDN } = require('class-validator');
const bcrypt = require('bcrypt');

async function initialize(db, env) {
  const email = env.ADMIN_EMAIL?.trim().toLowerCase();
  const origin = new URL(env.FRONTEND_URL);
  if (!isEmail(email) || !isFQDN(origin.hostname) || origin.protocol !== 'https:' ||
      origin.origin !== env.FRONTEND_URL || origin.hostname.endsWith('.local')) {
    throw new Error('Check ADMIN_EMAIL and DOMAIN');
  }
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

if (require.main === module) {
  const db = new PrismaClient();
  initialize(db, process.env).catch(error => {
    console.error(error.constructor === Error ? error.message : 'Could not initialize administrator');
    process.exitCode = 1;
  }).finally(() => db.$disconnect());
}
module.exports = { initialize };
