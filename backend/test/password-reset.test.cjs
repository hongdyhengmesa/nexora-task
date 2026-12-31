// Run from backend with node --test -r ts-node/register test/password-reset.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcrypt');
const { PasswordResetService } = require('../src/auth/password-reset.service');
const { JwtStrategy } = require('../src/auth/jwt.strategy');

const email = 'test@example.com';
const newPassword = 'Example password for tests';

function setup() {
  const account = { isActive: true, resetAttempts: 0, sessionVersion: 0 };
  const sent = [];
  const notices = [];
  const mail = {
    verifyResetDelivery: async () => true,
    sendResetCode: async (address, code) => sent.push({ address, code }),
    sendPasswordResetNotice: async address => notices.push(address),
  };
  const user = {
    findUnique: async () => ({ ...account }),
    findFirst: async ({ where }) => where.email === email && account.isActive &&
      where.resetCodeHash === account.resetCodeHash && account.resetExpiresAt > where.resetExpiresAt.gt
        ? { id: 'employee' } : null,
    updateMany: async ({ where, data }) => {
      if (where.email !== email || !account.isActive) return { count: 0 };
      if (where.resetCodeHash && where.resetCodeHash !== account.resetCodeHash) return { count: 0 };
      if (where.resetAttempts && account.resetAttempts >= where.resetAttempts.lt) return { count: 0 };
      for (const [field, value] of Object.entries(data)) {
        if (value?.increment) account[field] += value.increment;
        else account[field] = value;
      }
      return { count: 1 };
    },
  };
  const service = new PasswordResetService({ user }, mail, { get: () => undefined });
  return { account, sent, mail, notices, service };
}

test('only the registered address gets mail and no code is in the public response', async () => {
  const { account, sent, service } = setup();
  const response = await service.request(email.toUpperCase());
  assert.deepEqual(response, { success: true });
  assert.deepEqual(await service.request('unknown@example.com'), response);
  account.isActive = false;
  assert.deepEqual(await service.request(email), response);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].address, email);
  assert.match(sent[0].code, /^[0-9]{6}$/);
  assert.equal(account.resetCodeHash.length, 64);
  assert.equal(account.resetExpiresAt - account.resetRequestedAt, 600000);
});

test('expiry and five failed attempts prevent a reset', async () => {
  const { service, account, sent } = setup();
  await service.request(email);
  const code = sent[0].code;
  const wrong = code === '012345' ? '123456' : '012345';
  for (let i = 0; i < 5; i++) {
    await assert.rejects(service.verify({ email, code: wrong }), { status: 400 });
  }
  assert.equal(account.resetAttempts, 5);
  await assert.rejects(service.verify({ email, code }), { status: 400 });
  account.resetAttempts = 0;
  account.resetExpiresAt = new Date(0);
  await assert.rejects(service.verify({ email, code }), { status: 400 });
  assert.equal(account.sessionVersion, 0);
});

test('only one concurrent reset succeeds and earlier sessions fail validation', async () => {
  const { service, account, sent, notices } = setup();
  await service.request(email);
  const { resetToken } = await service.verify({ email, code: sent[0].code });
  const input = { email, resetToken, newPassword };
  const outcomes = await Promise.allSettled([service.reset(input), service.reset(input)]);
  assert.equal(outcomes.filter(r => r.status === 'fulfilled').length, 1);
  assert.equal(account.sessionVersion, 1);
  assert.equal(account.resetCodeHash, null);
  assert(await bcrypt.compare(newPassword, account.passwordHash));
  assert.deepEqual(notices, [email]);
  await assert.rejects(service.reset(input), { status: 400 });
  const context = { prisma: { user: { findUnique: async () => ({ ...account, sessions: [{ id: "s" }] }) } } };
  await assert.rejects(JwtStrategy.prototype.validate.call(context, { sub: "u", sid: "s", sessionVersion: 0 }), { status: 401 });
});

test('unconfigured email fails without issuing a code', async () => {
  const { service, mail, sent } = setup();
  mail.verifyResetDelivery = async () => false;
  await assert.rejects(service.request(email), { status: 503 });
  assert.equal(sent.length, 0);
});

const { MailService } = require('../src/mail/mail.service');
const nodemailer = require('nodemailer');

function gmail(config) {
  const settings = { SMTP_HOST: 'smtp.gmail.com', SMTP_PORT: '465', ...config };
  return new MailService({ get: key => settings[key] });
}

test('incomplete Gmail settings fail closed even with the local inbox enabled', async () => {
  const mail = gmail({ SMTP_USER: email, LOCAL_RESET_INBOX: 'true' });
  assert.equal(await mail.verifyResetDelivery(), false);
});

test('Gmail verifies once for simultaneous requests and sends from the configured account', async t => {
  let checks = 0;
  let sent;
  t.mock.method(nodemailer, 'createTransport', options => {
    assert.equal(options.secure, true);
    assert.equal(options.auth.user, email);
    assert.equal(options.auth.pass, 'abcdefghijklmnop');
    return {
      verify: async () => { checks++; return true; },
      sendMail: async message => { sent = message; },
    };
  });
  const mail = gmail({ SMTP_USER: email, SMTP_PASS: 'abcd efgh ijkl mnop' });
  assert.deepEqual(await Promise.all([mail.verifyResetDelivery(), mail.verifyResetDelivery()]), [true, true]);
  assert.equal(checks, 1);
  await mail.sendResetCode('recipient@example.test', '001234');
  assert.equal(sent.from, 'Nexora <' + email + '>');
  assert.match(sent.text, /001234/);
});

test('SMTP authentication failure returns 503 before any code is created', async t => {
  t.mock.method(nodemailer, 'createTransport', () => ({
    verify: async () => { throw Object.assign(new Error(), { code: 'EAUTH' }); },
  }));
  const mail = gmail({ SMTP_USER: email, SMTP_PASS: 'invalid' });
  const service = new PasswordResetService({}, mail, { get: () => undefined });
  await assert.rejects(service.request(email), { status: 503 });
});

test('verification consumes the code only once and never changes the password', async () => {
  const { service, account, sent } = setup();
  await service.request(email);
  const input = { email, code: sent[0].code };
  const results = await Promise.allSettled([service.verify(input), service.verify(input)]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1);
  const { resetToken } = results.find(r => r.status === 'fulfilled').value;
  assert.match(resetToken, /^[a-f0-9]{64}$/);
  assert.ok(!account.resetCodeHash.includes(resetToken));
  assert.equal(account.passwordHash, undefined);
  assert.equal(account.sessionVersion, 0);
  await assert.rejects(service.verify(input), { status: 400 });
  const reset = { email, resetToken, newPassword };
  await assert.rejects(service.reset({ ...reset, resetToken: '0'.repeat(64) }), { status: 400 });
  await assert.rejects(service.reset({ ...reset, email: 'other@example.org' }), { status: 400 });
  account.resetExpiresAt = new Date(0);
  await assert.rejects(service.reset(reset), { status: 400 });
});
