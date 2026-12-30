const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MailService } = require('../src/mail/mail.service');

test('Brevo sends reset codes, notices, and project invitation links over HTTPS', async t => {
  const requests = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    assert.equal(options.headers['api-key'], 'test-key');
    requests.push([url, options.body && JSON.parse(options.body)]);
    return new Response('{}', { status: options.body ? 201 : 200 });
  });
  const config = { BREVO_API_KEY: 'test-key', MAIL_FROM: 'mail@example.org' };
  const service = new MailService({ get: key => config[key] });
  assert.equal(await service.verifyResetDelivery(), true);
  const to = 'person@example.org';
  await service.sendResetCode(to, '012345');
  await service.sendPasswordResetNotice(to);
  const inviteUrl = 'https://example.onrender.com/accept-invite?token=example';
  const sent = await service.sendInvitation({ to, inviterName: 'Jane', role: 'EMPLOYEE',
    projectName: 'Planning', projectRole: 'MEMBER', expiresAt: new Date(), inviteUrl });
  assert.equal(sent.delivered, true); assert.equal(sent.mode, 'brevo');
  assert.equal(requests[0][0], 'https://api.brevo.com/v3/account');
  for (const [url, payload] of requests.slice(1)) {
    assert.equal(url, 'https://api.brevo.com/v3/smtp/email');
    assert.equal(payload.sender.email, config.MAIL_FROM);
    assert.deepEqual(payload.to, [{ email: to }]);
  }
  assert.ok(requests[1][1].textContent.includes('012345'));
  assert.ok(requests[3][1].htmlContent.includes(inviteUrl));
});

test('Brevo rejects invalid API credentials without falling back to console delivery', async t => {
  t.mock.method(global, 'fetch', async () => new Response(null, { status: 401 }));
  const config = { BREVO_API_KEY: 'invalid', MAIL_FROM: 'mail@example.org' };
  const service = new MailService({ get: key => config[key] });
  assert.equal(await service.verifyResetDelivery(), false);
  await assert.rejects(service.sendResetCode('person@example.org', '123456'), /401/);
});
