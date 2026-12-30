import { isEmail } from 'class-validator';

export interface MailTransport {
  verify(): Promise<boolean>;
  sendMail(message: {
    from: string;
    to: string | { name: string; address: string };
    subject: string;
    text: string;
    html?: string;
  }): Promise<unknown>;
}

export function brevoTransport(key: string, sender: string): MailTransport {
  if (!isEmail(sender)) throw new Error('MAIL_FROM must be a verified Brevo email address');
  const request = async (path: string, body?: object) => {
    const response = await fetch('https://api.brevo.com/v3/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error('Brevo request failed with status ' + response.status);
    return true;
  };
  return {
    verify: () => request('account'),
    sendMail: ({ to, subject, text, html }) => request('smtp/email', {
      sender: { email: sender, name: 'Nexora' },
      to: [{ email: typeof to === 'string' ? to : to.address }],
      subject, textContent: text, htmlContent: html,
    }),
  };
}
