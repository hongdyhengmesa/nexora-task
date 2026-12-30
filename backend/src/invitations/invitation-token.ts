import { createHash, randomBytes } from 'crypto';

/** Creates the raw, one-time token that goes into the invite link. */
export function generateInviteToken(): string {
  return randomBytes(32).toString('hex');
}

/** Only the hash is stored, so a database leak cannot reveal live invite links. */
export function hashInviteToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
