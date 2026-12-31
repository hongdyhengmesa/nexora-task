import { HttpException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isIP } from 'node:net';
import type { Request } from 'express';
import { PrismaService } from '../prisma/prisma.service';
import { MailService } from '../mail/mail.service';

const minute = 60_000;
export const windowMs = 10 * minute;
export const retentionDays = 30;
export const keyOf = (text: string) => createHash('sha256').update(text).digest('hex');

export function client(req: Request) {
  const raw = req.ip?.replace(/^::ffff:/, '') ?? '';
  const ip = isIP(raw) ? raw : 'unknown';
  const ua = req.get('user-agent') || '';
  const browser = /Edg/.test(ua) ? 'Edge' : /Firefox|FxiOS/.test(ua) ? 'Firefox' :
    /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'Other browser';
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' :
    /Windows/.test(ua) ? 'Windows' : /Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'unknown OS';
  const device = browser + ' · ' + os;
  // A device hint is for notifications only. Never use it to grant access.
  return { ip, device, deviceKey: keyOf(device + ':' + (req.get('x-nexora-device') || ip)) };
}

export type Client = ReturnType<typeof client>;
export type Risk = 'normal' | 'warning' | 'high';

@Injectable()
export class SecurityService implements OnModuleInit, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private readonly log = new Logger(SecurityService.name);

  constructor(private db: PrismaService, private mail: MailService) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.cleanup(), 6 * 60 * minute);
    this.timer.unref();
    void this.cleanup();
  }

  onModuleDestroy() { clearInterval(this.timer); }

  async cleanup() {
    const cutoff = new Date(Date.now() - retentionDays * 86400000);
    try {
      await this.db.securityCounter.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await this.db.ipBlock.deleteMany({ where: { expiresAt: { lt: new Date() } } });
      await this.db.securityEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
      await this.db.loginSession.deleteMany({ where: { expiresAt: { lt: cutoff } } });
      await this.db.authenticator.updateMany({
        where: { enabled: true, replacement: { not: null }, createdAt: { lt: new Date(Date.now() - windowMs) } },
        data: { replacement: null, pendingSession: null },
      });
      await this.db.authenticator.deleteMany({ where: { enabled: false, createdAt: { lt: new Date(Date.now() - windowMs) } } });
    } catch { this.log.warn('Security history cleanup failed'); }
  }

  async event(c: Client, action: string, risk: Risk, userId?: string, target?: string) {
    await this.db.securityEvent.create({ data: { userId, action, risk, ip: c.ip, device: c.device, target } });
  }

  // One PostgreSQL statement per bucket keeps retries bounded across API replicas.
  async hit(scope: string, duration = windowMs) {
    const key = keyOf(scope);
    const [row] = await this.db.$queryRaw<{ hits: number; expiresAt: Date }[]>`
      INSERT INTO security_counters ("key", hits, "expiresAt")
      VALUES (${key}, 1, ${new Date(Date.now() + duration)})
      ON CONFLICT ("key") DO UPDATE SET
        hits = CASE WHEN security_counters."expiresAt" <= NOW() THEN 1 ELSE security_counters.hits + 1 END,
        "expiresAt" = CASE WHEN security_counters."expiresAt" <= NOW()
          THEN EXCLUDED."expiresAt" ELSE security_counters."expiresAt" END
      RETURNING hits, "expiresAt"`;
    return row;
  }

  deny(until: Date): never {
    const seconds = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
    throw new HttpException({ statusCode: 429, retryAfter: seconds,
      message: 'Too many requests. Try again in ' + Math.ceil(seconds / 60) + ' min.' }, 429);
  }

  async limit(c: Client, key: string, max: number, duration = windowMs) {
    const row = await this.hit(key, duration);
    if (row.hits === max + 1) await this.event(c, 'Rate limit reached', 'warning');
    if (row.hits > max) this.deny(row.expiresAt);
  }

  // Reserve capacity before bcrypt so parallel requests cannot all pass the check.
  async reserveLogin(c: Client, email: string) {
    const pair = 'pair:' + c.ip + ':' + email;
    const account = 'account:' + email;
    const local = await this.hit(pair);
    if (local.hits > 5) this.deny(local.expiresAt);
    const global = await this.hit(account);
    if (global.hits > 15) this.deny(global.expiresAt);
    return {
      threshold: local.hits === 5 || global.hits === 15,
      release: () => this.db.securityCounter.updateMany({
        where: { hits: { gt: 0 }, OR: [
          { key: keyOf(pair), expiresAt: local.expiresAt },
          { key: keyOf(account), expiresAt: global.expiresAt },
        ] },
        data: { hits: { decrement: 1 } },
      }),
    };
  }

  async failure(c: Client, threshold: boolean, userId?: string, factor = false) {
    const network = await this.hit('fail:' + c.ip);
    await this.event(c, factor ? 'Failed second factor' : 'Failed login', 'warning', userId);
    if (threshold) {
      await this.event(c, 'Login restricted', 'high', userId);
    }
    if (network.hits === 20) await this.autoBlock(c, 'Repeated failed logins');
  }

  async autoBlock(c: Client, reason: string) {
    if (c.ip === 'unknown') return;
    const expiresAt = new Date(Date.now() + 15 * minute);
    await this.db.ipBlock.upsert({ where: { ip: c.ip }, create: { ip: c.ip, reason, expiresAt },
      update: { reason, expiresAt } });
    await this.event(c, 'Automatic IP block', 'high', undefined, reason);
    const admin = process.env.ADMIN_EMAIL;
    if (admin) void this.alert(admin, 'Automatic IP block', c);
  }

  async alert(email: string, action: string, c: Client) {
    try {
      if ((await this.hit('alert:' + email + ':' + action, 60 * minute)).hits === 1) {
        await this.mail.sendSecurityAlert(email, action, c.device, c.ip);
      }
    } catch { this.log.warn('Could not send a security alert'); }
  }

  async recordSession(c: Client, userId: string, email: string, version: number, id: string, expiresAt: Date, signup: boolean) {
    const last = await this.db.loginSession.findFirst({ where: { userId, deviceKey: c.deviceKey } });
    const unfamiliar = !signup && !last;
    await this.db.loginSession.create({ data: { ...c, id, userId, version, expiresAt } });
    await this.event(c, signup ? 'Account created' : unfamiliar ? 'New device login' : 'Login', unfamiliar ? 'warning' : 'normal', userId);
    if (unfamiliar) void this.alert(email, 'New device login', c);
  }
}
