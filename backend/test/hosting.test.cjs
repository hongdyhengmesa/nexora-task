const { test } = require('node:test');
const assert = require('node:assert/strict');
const { initialize } = require('../scripts/first-admin.cjs');

const settings = {
  FRONTEND_URL: 'https://tasks.example.org',
  ADMIN_EMAIL: 'Owner@example.org',
  JWT_SECRET: 'a'.repeat(64),
  RESET_CODE_SECRET: 'b'.repeat(64),
};

test('production creates one admin only on an empty database', async () => {
  const users = [];
  const db = { user: { count: async () => users.length, create: async ({data}) => users.push(data) } };
  await initialize(db, settings);
  await initialize(db, { ...settings, ADMIN_EMAIL: 'another@example.org' });
  assert.equal(users.length, 1);
  assert.equal(users[0].role, 'ADMIN');
  assert.equal(users[0].email, 'owner@example.org');
  assert.equal(require('bcrypt').getRounds(users[0].passwordHash), 10);
});

test('production rejects a local link, missing admin and shared secrets', async () => {
  await assert.rejects(initialize({}, { ...settings, FRONTEND_URL: 'https://localhost' }), /DOMAIN/);
  await assert.rejects(initialize({}, { ...settings, ADMIN_EMAIL: '' }), /ADMIN_EMAIL/);
  await assert.rejects(initialize({}, { ...settings, JWT_SECRET: settings.RESET_CODE_SECRET }), /separate/);
});
