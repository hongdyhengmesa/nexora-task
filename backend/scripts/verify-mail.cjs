// Use the same configuration and transport as the API without issuing an OTP.
const { ConfigModule, ConfigService } = require('@nestjs/config');
const { MailService } = require(process.env.NEXORA_PRODUCTION === 'true' ? '../dist/mail/mail.service' : '../src/mail/mail.service');

async function main() {
  await ConfigModule.forRoot();
  const mail = new MailService(new ConfigService());
  if (!(await mail.verifyResetDelivery())) {
    console.error('Email verification failed. Check the SMTP settings and sender credentials.');
    process.exitCode = 1;
    return;
  }
  console.log('SMTP verification passed. No email was sent.');
}
main().catch(() => {
  console.error('Could not verify email configuration.');
  process.exitCode = 1;
});
