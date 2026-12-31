// Run through test/security-local.sh, which provides an isolated database and test keys.
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const url = new URL(process.env.DATABASE_URL);
assert.equal(url.hostname, 'localhost');
assert.match(url.searchParams.get('host') || '', /^\/(private\/)?tmp\/nexora-security\.[a-zA-Z0-9]+$/);
assert.equal(url.pathname, '/postgres');
const { NestFactory } = require('@nestjs/core');
const { ValidationPipe } = require('@nestjs/common');
const { TOTP } = require('otpauth');
const { AppModule } = require('../dist/app.module');
const { PrismaService } = require('../dist/prisma/prisma.service');
const { MailService } = require('../dist/mail/mail.service');
const bcrypt = require('bcrypt');

async function run() {
  const app = await NestFactory.create(AppModule, { logger: ['error'] });
  const db = app.get(PrismaService);
  const alerts = [];
  app.get(MailService).sendSecurityAlert = async (_, action) => alerts.push(action);
  app.setGlobalPrefix('api');
  app.set('trust proxy', 1);
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
  if (process.env.TEST_BROWSER) {
    const root = join(__dirname, '../../frontend/dist');
    app.useStaticAssets(root);
    app.use((req,res,next) => req.path.startsWith('/api/') ? next() : res.sendFile(join(root,'index.html')));
  }
  await app.listen(0, '127.0.0.1');
  try {
    const base = await app.getUrl();
    async function call(path, status, token, body, ip = '192.0.2.1', method = body ? 'POST' : 'GET') {
      const res = await fetch(base + '/api/' + path, { method,
        headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': ip, ...(token && { Authorization: 'Bearer ' + token }) },
        body: body && JSON.stringify(body) });
      assert.equal(res.status, status, path + ' returned ' + res.status + ', expected ' + status);
      return res.json();
    }
    const password = randomBytes(16).toString('hex');
    const admin = { email: 'admin@example.org', password };
    const passwordHash = await bcrypt.hash(password, 10);
    await db.user.create({ data: { email: admin.email, passwordHash, fullName: 'Test Admin', role: 'ADMIN' } });
    const first = (await call('auth/login', 200, null, admin)).accessToken;
    await call('security/overview', 403, first);
    const setup = await call('security/setup', 201, first, { password });
    const totp = new TOTP({ secret: setup.secret });
    const code = totp.generate({ timestamp: Date.now() - 30000 });
    const { codes } = await call('security/confirm', 201, first, { code });
    assert.equal(codes.length, 8);
    await call('auth/me', 401, first);
    assert.deepEqual(await call('auth/login', 200, null, admin), { requiresFactor: true });
    await call('auth/login', 401, null, { ...admin, factor: code });
    const token = (await call('auth/login', 200, null, { ...admin, factor: totp.generate() })).accessToken;
    const backup = { ...admin, factor: codes[0] };
    await call('auth/login', 200, null, backup);
    await call('auth/login', 401, null, backup);
    const stored = await db.authenticator.findFirst();
    assert(!stored.encrypted.includes(setup.secret) && !stored.recovery.includes(codes[1]));
    console.log('PASS admin enrollment, session invalidation, authenticator and recovery replay checks');
    const ip = '192.0.2.9';
    const employee = { email: 'member@example.org', password, fullName: 'Team Member' };
    const member = (await call('auth/register', 201, null, employee, ip)).accessToken;
    await call('security/overview', 403, member);
    await call('security/blocks', 403, member, { ip });
    const own = await call('security/sessions?scope=all', 200, member);
    assert.equal(own.length, 1);
    const sessions = await call('security/sessions?scope=all', 200, token);
    await call('security/sessions/' + sessions.find(s => s.current).id, 404, member, null, ip, 'DELETE');
    await call('security/blocks', 400, token, { ip: '192.0.2.1' });
    await call('security/blocks', 201, token, { ip });
    await call('auth/me', 429, member, null, ip);
    await call('security/unblock', 201, token, { ip });
    await call('auth/me', 200, member, null, ip);
    await call('security/sessions/' + own[0].id, 200, token, null, ip, 'DELETE');
    await call('auth/me', 401, member);
    const next = (await call('auth/login', 200, null, employee, ip)).accessToken;
    const stream = await fetch(base + '/api/notifications/stream', {
      headers: { Authorization: 'Bearer ' + next, Accept: 'text/event-stream' }, signal: AbortSignal.timeout(30000),
    });
    assert.equal(stream.status, 200);
    const ended = stream.text().then(text => text.includes('ready'), () => false);
    await call('security/logout', 201, next, {});
    await call('auth/me', 401, next);
    console.log('PASS permissions, manual blocks, logout and admin revocation');
    const source = '192.0.2.42';
    for (let i = 0; i < 4; i++) {
      const body = { email: 'test' + i + '@example.org', password };
      await Promise.all(Array.from({ length: 5 }, () => call('auth/login', 401, null, body, source)));
      await call('auth/login', 429, null, body, source);
    }
    await call('auth/me', 429, token, null, source);
    await call('health', 200, null, null, source);
    const log = await call('security/overview?risk=high', 200, token);
    assert(log.events.every(e => e.risk === 'high'));
    assert(log.blocks.some(b => b.ip === source));
    assert(log.events.some(e => e.action === 'Automatic IP block'));
    assert(!JSON.stringify(log).includes(password));
    assert(alerts.includes('New device login') && alerts.includes('Automatic IP block'));
    console.log('PASS automatic blocking, risk filter, alert triggers with mock mail');
    await call('security/setup', 400, token, { password });
    const replacement = await call('security/setup', 201, token, { password, factor: codes[1] });
    await call('auth/login', 200, null, { ...admin, factor: codes[2] });
    const changed = await call('security/confirm', 201, token, { code: new TOTP({ secret: replacement.secret }).generate() });
    await call('auth/me', 401, token);
    await call('auth/login', 401, null, { ...admin, factor: codes[3] });
    const fresh = (await call('auth/login', 200, null, { ...admin, factor: changed.codes[0] })).accessToken;
    await call('security/sessions', 200, fresh, null, ip, 'DELETE');
    await call('auth/me', 401, fresh);
    console.log('PASS protected authenticator replacement and sign out everywhere');
    if (process.env.TEST_BROWSER) {
      const { chromium } = require(process.env.TEST_BROWSER);
      const browser = await chromium.launch({ channel: 'chrome' });
      try {
        await db.user.create({ data: { email: 'browser@example.org', passwordHash, fullName: 'Browser Admin', role: 'ADMIN' } });
        const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
        await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort());
        page.setDefaultTimeout(6000);
        const login = async () => {
          await page.goto(base + '/login');
          await page.fill('#email','browser@example.org');
          await page.fill('#password',password);
          await page.click('.login-submit');
        };
        await login();
        await page.fill('#setup-input',password);
        await page.click('.security-setup .btn-primary');
        const secret = await page.locator('.security-setup code').innerText();
        await page.fill('#setup-input',new TOTP({secret}).generate());
        await page.click('.security-setup .btn-primary');
        const recovery = await page.locator('.security-codes code').first().innerText();
        await page.click('.security-setup .btn-primary');
        await page.waitForURL('**/login');
        await login();
        await page.fill('#factor',recovery);
        await page.click('.login-card .btn-primary');
        await page.waitForURL(base + '/');
        await page.goto(base + '/security');
        for (const width of [360, 768, 1440]) {
          await page.setViewportSize({ width, height: 850 });
          await page.evaluate(theme => document.documentElement.dataset.theme = theme, width === 768 ? 'dark' : 'light');
          for (const name of ['Activity', 'Sessions', 'IP blocks']) {
            await page.getByRole('button', {name, exact:true}).click();
            await page.locator('.security-row').first().waitFor();
            assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' overflow at ' + width);
          }
        }
        console.log('PASS Chrome setup, sign-in and all three security tabs at 360, 768 and 1440 px');
      } finally { await browser.close(); }
    }
    assert(await ended, 'revoked event stream should close within 30 seconds');
    console.log('PASS revoked stream closure');
  } finally { await app.close(); }
}
run().catch(error => { console.error(error); process.exitCode = 1; });
