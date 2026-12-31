import { brevoTransport, MailTransport } from './brevo';
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Role } from '@prisma/client';
import * as nodemailer from 'nodemailer';

export interface InvitationEmail {
  to: string;
  inviterName: string;
  role: Role;
  jobTitle: string | null;
  departmentName: string | null;
  projectName?: string;
  projectRole?: string;
  existing?: boolean;
  inviteUrl: string;
  expiresAt: Date;
}

export interface MailResult {
  delivered: boolean;
  mode: 'smtp' | 'brevo' | 'console';
}

const ROLE_LABEL: Record<Role, string> = {
  ADMIN: 'administrator',
  MANAGER: 'manager',
  EMPLOYEE: 'employee',
};

@Injectable()
export class MailService {
  private readonly logger = new Logger(MailService.name);
  private readonly transporter: MailTransport | null;
  private readonly resetTransport: MailTransport | null;
  private readonly from: string;

  private readonly transportMode: MailResult['mode'] = 'smtp';
  private verification?: Promise<boolean>;
  private verifyAfter = 0;

  constructor(config: ConfigService) {
    const host = config.get<string>('SMTP_HOST')?.trim();
    const user = config.get<string>('SMTP_USER')?.trim();
    const gmail = host?.toLowerCase() === 'smtp.gmail.com';
    const password = config.get<string>('SMTP_PASS');
    const pass = gmail ? password?.replace(/\s/g, '') : password;
    const sender = config.get<string>('MAIL_FROM');
    this.from = gmail && user && (!sender || sender.endsWith('@nexora.local>'))
      ? `Nexora <${user}>` : sender || 'Nexora <no-reply@nexora.local>';

    const key = config.get<string>('BREVO_API_KEY')?.trim();
    if (key) {
      this.transportMode = 'brevo';
      this.transporter = this.resetTransport = brevoTransport(key, this.from.trim());
      return;
    }

    if (!host) {
      this.transporter = null;
      this.resetTransport = config.get<string>('LOCAL_RESET_INBOX') === 'true'
        ? nodemailer.createTransport({ host: 'mailpit', port: 1025, secure: false })
        : null;
      return;
    }

    if ((gmail && !user) || (user && !pass)) {
      this.logger.warn('SMTP credentials incomplete. Email delivery is disabled.');
      this.transporter = this.resetTransport = null;
      return;
    }

    const port = Number(config.get<string>('SMTP_PORT') || 587);
    this.transporter = nodemailer.createTransport({
      host, port,
      secure: port === 465 || config.get<string>('SMTP_SECURE') === 'true',
      requireTLS: (gmail || config.get('NEXORA_PRODUCTION') === 'true') && port !== 465,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 15000,
      auth: user ? { user, pass } : undefined,
    });
    this.resetTransport = this.transporter;
  }

  // Check SMTP before the account lookup so a failed login cannot look like
  // a successful send or reveal which email addresses are registered.
  async verifyResetDelivery(): Promise<boolean> {
    if (!this.resetTransport) return false;
    if (!this.verification || Date.now() >= this.verifyAfter) {
      this.verifyAfter = Infinity;
      this.verification = this.resetTransport.verify().then(() => {
        this.verifyAfter = Date.now() + 60_000;
        return true;
      }).catch((error: NodeJS.ErrnoException) => {
        this.logger.error(`Email verification failed (${error.code || 'connection error'})`);
        this.verifyAfter = Date.now() + 10_000;
        return false;
      });
    }
    return this.verification;
  }

  async sendResetCode(to: string, code: string) {
    if (!this.resetTransport) throw new Error('SMTP unavailable');
    await this.resetTransport.sendMail({
      from: this.from, to: { name: '', address: to },
      subject: 'Your Nexora password reset code',
      text: [
        'Use this code to reset your Nexora password:',
        code,
        'It expires in 10 minutes. Do not share this code.',
        'If you did not request this change, ignore this email.',
      ].join('\n\n'),
      html: `<div style="font-family:system-ui,sans-serif;color:#1e293b;max-width:480px;margin:auto">
        <h2>Reset your Nexora password</h2>
        <p>Enter this code in Nexora within 10 minutes.</p>
        <p style="font-size:32px;font-weight:700;letter-spacing:6px;color:#4338ca">${code}</p>
        <p>Do not share this code. If you did not request a password reset, ignore this email.</p>
      </div>`,
    }).catch(error => {
      this.verifyAfter = 0;
      throw error;
    });
  }

  async sendSecurityAlert(to: string, action: string, device: string, ip: string) {
    if (!this.transporter) throw new Error('Email unavailable');
    await this.transporter.sendMail({
      from: this.from, to: { name: '', address: to }, subject: 'Nexora security alert · ' + action,
      text: [action, new Date().toUTCString(), device, 'IP ' + ip,
        'If this was unexpected, open Nexora directly, review your sessions and change your password.'].join('\n'),
    });
  }

  async sendPasswordResetNotice(to: string) {
    await this.resetTransport?.sendMail({
      from: this.from, to: { name: '', address: to },
      subject: 'Your Nexora password was reset',
      text: 'Your Nexora password was reset and existing sessions were signed out. If you did not do this, contact your administrator immediately.',
    });
  }

  async sendInvitation(input: InvitationEmail): Promise<MailResult> {
    const destination = input.projectName ? input.projectName + ' on Nexora' : 'Nexora';
    const subject = `${input.inviterName} invited you to ${destination}`;
    const role = input.projectRole?.toLowerCase() ?? ROLE_LABEL[input.role];
    const position = input.jobTitle ? `${role} (${input.jobTitle})` : role;
    const where = input.projectName || (input.departmentName
      ? `the ${input.departmentName} department` : 'the workspace');
    const instruction = input.existing ? 'Sign in to accept or decline this project invitation.' : 'Open this link to set your name and password.';
    const expires = input.expiresAt.toUTCString();

    const text = [
      `${input.inviterName} invited you to join Nexora as ${position} in ${where}.`,
      '',
      instruction,
      input.inviteUrl,
      '',
      `This invitation expires on ${expires}.`,
      'If you were not expecting this email, you can ignore it.',
    ].join('\n');

    const html = `
      <div style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;max-width:520px;margin:0 auto;color:#1f2937">
        <h2 style="margin:0 0 12px">Join Nexora</h2>
        <p><strong>${escapeHtml(input.inviterName)}</strong> invited you to join as
          <strong>${escapeHtml(position)}</strong> in <strong>${escapeHtml(where)}</strong>.</p>
        <p>${instruction}</p>
        <p style="margin:24px 0">
          <a href="${escapeHtml(input.inviteUrl)}"
             style="background:#4f46e5;color:#fff;padding:12px 20px;border-radius:8px;text-decoration:none;display:inline-block">
            ${input.existing ? 'Review invitation' : 'Accept invitation'}
          </a>
        </p>
        <p style="font-size:13px;color:#6b7280">Or paste this link into your browser:<br>
          <span style="word-break:break-all">${input.inviteUrl}</span></p>
        <p style="font-size:13px;color:#6b7280">This invitation expires on ${expires}.</p>
      </div>`;

    if (!this.transporter) {
      if (input.projectName) return { delivered: false, mode: 'console' };
      this.logger.log(
        [
          '',
          '──────────── DEV EMAIL (SMTP not configured) ────────────',
          `To:      ${input.to}`,
          `Subject: ${subject}`,
          '',
          text,
          '─────────────────────────────────────────────────────────',
        ].join('\n'),
      );
      return { delivered: false, mode: 'console' };
    }

    try {
      await this.transporter.sendMail({
        from: this.from,
        to: input.to,
        subject,
        text,
        html,
      });
      return { delivered: true, mode: this.transportMode };
    } catch (error) {
      this.logger.error('Invitation email failed. Check the mail credentials and sender settings.');
      return { delivered: false, mode: this.transportMode };
    }
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
