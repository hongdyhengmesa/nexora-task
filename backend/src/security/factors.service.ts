import { BadRequestException, Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Secret, TOTP } from 'otpauth';
import * as bcrypt from 'bcrypt';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/interfaces/auth-user.interface';
import { Client, keyOf, SecurityService, windowMs } from './security.service';

@Injectable()
export class FactorsService {
  constructor(private db: PrismaService, private security: SecurityService) {}

  private key() {
    const key = process.env.MFA_ENCRYPTION_KEY || '';
    if (!/^[a-f0-9]{64}$/i.test(key)) {
      throw new ServiceUnavailableException('Authenticator setup requires a server encryption key. Contact your administrator.');
    }
    return Buffer.from(key, 'hex');
  }

  private seal(userId: string, secret: string) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key(), nonce);
    cipher.setAAD(Buffer.from(userId));
    const data = Buffer.concat([cipher.update(secret), cipher.final()]);
    return Buffer.concat([nonce, cipher.getAuthTag(), data]).toString('base64');
  }

  private generator(userId: string, encrypted: string) {
    const data = Buffer.from(encrypted, 'base64');
    const cipher = createDecipheriv('aes-256-gcm', this.key(), data.subarray(0, 12));
    cipher.setAAD(Buffer.from(userId));
    cipher.setAuthTag(data.subarray(12, 28));
    const secret = Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]).toString();
    return new TOTP({ secret });
  }

  private step(userId: string, encrypted: string, code: string) {
    if (!/^\d{6}$/.test(code)) return null;
    const timestamp = Date.now();
    const delta = this.generator(userId, encrypted).validate({ timestamp, token: code, window: 1 });
    return delta === null ? null : Math.floor(timestamp / 30000) + delta;
  }

  async check(userId: string, code: string) {
    const factor = await this.db.authenticator.findUnique({ where: { userId } });
    if (!factor?.enabled) return false;
    const where = { userId, enabled: true, encrypted: factor.encrypted };
    const step = this.step(userId, factor.encrypted, code);
    if (step !== null) {
      return (await this.db.authenticator.updateMany({
        where: { ...where, lastStep: { lt: step } }, data: { lastStep: step },
      })).count === 1;
    }
    const digest = keyOf(code.toLowerCase());
    if (!factor.recovery.includes(digest)) return false;
    return (await this.db.authenticator.updateMany({
      where: { ...where, recovery: { equals: factor.recovery } },
      data: { recovery: factor.recovery.filter(key => key !== digest) },
    })).count === 1;
  }

  async start(actor: AuthUser, password: string, c: Client, factor?: string) {
    await this.security.limit(c, 'setup:' + actor.id, 5);
    const user = await this.db.user.findUniqueOrThrow({ where: { id: actor.id } });
    if (!await bcrypt.compare(password, user.passwordHash)) throw new BadRequestException('Check your current password.');
    const secret = new Secret({ size: 20 });
    const totp = new TOTP({ issuer: 'Nexora', label: actor.email, secret });
    const encrypted = this.seal(actor.id, secret.base32);
    const existing = await this.db.authenticator.findUnique({ where: { userId: actor.id } });
    if (existing?.enabled) {
      if (!factor || !await this.check(actor.id, factor)) {
        throw new BadRequestException('Enter a fresh code from your current app or an unused recovery code.');
      }
      const result = await this.db.authenticator.updateMany({
        where: { userId: actor.id, enabled: true, encrypted: existing.encrypted },
        data: { pendingSession: actor.sessionId, replacement: encrypted, createdAt: new Date() },
      });
      if (!result.count) throw new BadRequestException('Restart setup.');
      await this.security.event(c, 'Authenticator replacement started', 'warning', actor.id);
      void this.security.alert(actor.email, 'Authenticator replacement started', c);
      return { uri: totp.toString(), secret: secret.base32 };
    }
    await this.db.$transaction(async tx => {
      await tx.authenticator.deleteMany({ where: { userId: actor.id, enabled: false } });
      if (await tx.authenticator.findUnique({ where: { userId: actor.id } })) {
        throw new BadRequestException('Two-factor authentication is already enabled.');
      }
      await tx.authenticator.create({ data: { userId: actor.id, encrypted, pendingSession: actor.sessionId } });
    });
    return { uri: totp.toString(), secret: secret.base32 };
  }

  async confirm(actor: AuthUser, code: string, c: Client) {
    await this.security.limit(c, 'confirm:' + actor.id, 10);
    const userId = actor.id;
    const pending = await this.db.authenticator.findUnique({ where: { userId } });
    if (!pending || pending.pendingSession !== actor.sessionId || (pending.enabled && !pending.replacement) || Date.now() - pending.createdAt.getTime() >= windowMs) {
      throw new BadRequestException('Setup expired. Start again.');
    }
    const encrypted = pending.replacement ?? pending.encrypted;
    const step = this.step(userId, encrypted, code);
    if (step === null) throw new BadRequestException('Check the six-digit code in your authenticator.');
    const codes = Array.from({ length: 8 }, () => randomBytes(8).toString('hex'));
    await this.db.$transaction(async tx => {
      const claimed = await tx.authenticator.updateMany({
        where: { userId, pendingSession: actor.sessionId, enabled: pending.enabled, encrypted: pending.encrypted, replacement: pending.replacement },
        data: { enabled: true, encrypted, replacement: null, pendingSession: null, recovery: codes.map(keyOf), lastStep: step },
      });
      if (!claimed.count) throw new BadRequestException('Restart setup.');
      const changed = await tx.user.updateMany({ where: { id: userId, sessionVersion: actor.sessionVersion },
        data: { sessionVersion: { increment: 1 } } });
      if (!changed.count) throw new UnauthorizedException();
      await tx.securityEvent.create({ data: {
        action: pending.enabled ? 'Authenticator replaced' : 'Two-factor enabled',
        risk: 'normal', userId, ip: c.ip, device: c.device,
      } });
    });
    void this.security.alert(actor.email, pending.enabled ? 'Authenticator replaced' : 'Two-factor authentication enabled', c);
    return { codes };
  }
}
