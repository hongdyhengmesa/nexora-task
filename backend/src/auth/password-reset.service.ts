import { BadRequestException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import * as bcrypt from 'bcrypt';
import { MailService } from '../mail/mail.service';
import { PrismaService } from '../prisma/prisma.service';
import { ResetPasswordDto, VerifyResetCodeDto } from './dto/password-reset.dto';

const TTL = 10 * 60_000;
const COOLDOWN = 60_000;
const MAX_ATTEMPTS = 5;
const INVALID = 'Invalid or expired code. Check the latest email or request a new code.';

@Injectable()
export class PasswordResetService {
  private readonly logger = new Logger(PasswordResetService.name);
  private readonly secret: string | Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly mail: MailService,
    config: ConfigService,
  ) {
    // An ephemeral key keeps local development usable without a shared secret.
    this.secret = config.get<string>('RESET_CODE_SECRET') || randomBytes(32);
  }

  private digest(email: string, requestedAt: Date, code: string) {
    return createHmac('sha256', this.secret)
      .update(JSON.stringify([email, requestedAt.getTime(), code]))
      .digest();
  }

  async request(address: string) {
    if (!(await this.mail.verifyResetDelivery())) {
      throw new ServiceUnavailableException('Password reset email is unavailable. Contact your administrator.');
    }
    const email = address.toLowerCase();
    const code = randomInt(1_000_000).toString().padStart(6, '0');
    const now = new Date();
    const resetCodeHash = this.digest(email, now, code).toString('hex');
    // Claim the resend window atomically, even with simultaneous requests.
    const claimed = await this.prisma.user.updateMany({
      where: {
        email, isActive: true,
        AND: [
          { OR: [{ resetRequestedAt: null }, { resetRequestedAt: { lte: new Date(+now - COOLDOWN) } }] },
          { OR: [{ resetAttempts: { lt: MAX_ATTEMPTS } }, { resetExpiresAt: { lte: now } }] },
        ],
      },
      data: {
        resetCodeHash, resetRequestedAt: now,
        resetExpiresAt: new Date(+now + TTL), resetAttempts: 0,
      },
    });
    // The response never reveals whether a matching account received mail.
    if (claimed.count) {
      void this.mail.sendResetCode(email, code).catch(async () => {
        this.logger.error('Password reset delivery failed');
        await this.prisma.user.updateMany({
          where: { email, resetCodeHash },
          data: { resetCodeHash: null, resetRequestedAt: null, resetExpiresAt: null, resetAttempts: 0 },
        }).catch(() => this.logger.error('Unable to clear undelivered reset code'));
      });
    }
    return { success: true };
  }

  async verify({ email: address, code }: VerifyResetCodeDto) {
    const email = address.toLowerCase();
    const account = await this.prisma.user.findUnique({
      where: { email },
      select: { resetCodeHash: true, resetRequestedAt: true, resetExpiresAt: true, resetAttempts: true, isActive: true },
    });
    if (!account?.isActive || !account.resetCodeHash || account.resetCodeHash.startsWith('verified:') || !account.resetRequestedAt ||
        !account.resetExpiresAt || account.resetExpiresAt <= new Date() || account.resetAttempts >= MAX_ATTEMPTS) {
      throw new BadRequestException(INVALID);
    }
    const where = {
      email, isActive: true, resetCodeHash: account.resetCodeHash,
      resetAttempts: { lt: MAX_ATTEMPTS },
    };
    const expected = Buffer.from(account.resetCodeHash, 'hex');
    if (!timingSafeEqual(expected, this.digest(email, account.resetRequestedAt, code))) {
      await this.prisma.user.updateMany({ where, data: { resetAttempts: { increment: 1 } } });
      throw new BadRequestException(INVALID);
    }

    // Replacing the code digest atomically prevents concurrent exchanges and replay.
    const resetToken = randomBytes(32).toString('hex');
    const verified = await this.prisma.user.updateMany({
      where: { ...where, resetExpiresAt: { gt: new Date() } },
      data: {
        resetCodeHash: this.tokenDigest(email, resetToken),
        resetExpiresAt: new Date(Date.now() + TTL),
      },
    });
    if (!verified.count) throw new BadRequestException(INVALID);
    return { resetToken };
  }

  private tokenDigest(email: string, token: string) {
    return 'verified:' + createHmac('sha256', this.secret)
      .update(JSON.stringify([email, token])).digest('hex');
  }

  async reset({ email: address, resetToken, newPassword }: ResetPasswordDto) {
    if (Buffer.byteLength(newPassword) > 72) {
      throw new BadRequestException('Password must be at most 72 bytes');
    }
    const email = address.toLowerCase();
    const where = { email, isActive: true, resetCodeHash: this.tokenDigest(email, resetToken) };
    const expired = 'Verification expired or already used. Request a new code.';
    const account = await this.prisma.user.findFirst({
      where: { ...where, resetExpiresAt: { gt: new Date() } }, select: { id: true },
    });
    if (!account) throw new BadRequestException(expired);
    const passwordHash = await bcrypt.hash(newPassword, 10);
    // Consume the current challenge, change the password and revoke sessions
    // in one write. A concurrent resend or successful reset invalidates it.
    const result = await this.prisma.user.updateMany({
      where: { ...where, resetExpiresAt: { gt: new Date() } },
      data: {
        passwordHash, sessionVersion: { increment: 1 },
        resetCodeHash: null, resetExpiresAt: null, resetRequestedAt: null, resetAttempts: 0,
      },
    });
    if (!result.count) throw new BadRequestException(expired);
    void this.mail.sendPasswordResetNotice(email)
      .catch(() => this.logger.warn('Could not deliver password reset confirmation'));
    return { success: true };
  }
}
