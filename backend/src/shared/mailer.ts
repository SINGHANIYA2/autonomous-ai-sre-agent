import crypto from 'crypto';
import nodemailer from 'nodemailer';
import { AppError } from './errors';

export function generateOtpCode(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashOtpCode(code: string, userId: string): string {
  return crypto.createHash('sha256').update(`${userId}:${code}`, 'utf8').digest('hex');
}

export function verifyOtpHash(code: string, userId: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashOtpCode(code, userId), 'hex');
  const expected = Buffer.from(expectedHash, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

export async function sendOtpEmail(params: {
  to: string;
  code: string;
  purpose: 'REGISTER' | 'LOGIN' | 'RESET_PASSWORD' | 'FORGOT_TENANT';
  fullName?: string;
}): Promise<'smtp' | 'console_dev'> {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const from = process.env.SMTP_FROM?.trim() || user || 'no-reply@sre-agent.local';

  const isRegister = params.purpose === 'REGISTER';
  const isReset = params.purpose === 'RESET_PASSWORD';
  const isForgotTenant = params.purpose === 'FORGOT_TENANT';
  const subject = isRegister
    ? 'Verify your Autonomous AI SRE Agent account'
    : isReset
      ? 'Reset your Autonomous AI SRE Agent password'
      : isForgotTenant
        ? 'Verify your email to recover your Tenant Slug'
        : 'Your Autonomous AI SRE Agent Sign-In Verification Code';

  const heading = isRegister
    ? 'Verify Your Email Address'
    : isReset
      ? 'Password Reset Verification'
      : isForgotTenant
        ? 'Tenant Slug Recovery'
        : 'Sign-In Verification Code';
  const actionText = isRegister
    ? 'Thank you for registering with Autonomous AI SRE Agent. Use the one-time verification code below to activate your organization and admin account:'
    : isReset
      ? 'A password reset was requested for your Autonomous AI SRE Agent account. Enter the one-time verification code below to set a new password:'
      : isForgotTenant
        ? 'A tenant slug recovery request was initiated for this email address. Enter the one-time verification code below to receive your tenant details by email:'
        : 'A sign-in attempt was initiated for your Autonomous AI SRE Agent account. Enter the one-time verification code below to complete sign-in:';

  const greeting = params.fullName ? `Hi ${params.fullName},` : 'Hello,';

  const textBody = [
    greeting,
    '',
    actionText,
    '',
    `Verification Code: ${params.code}`,
    '',
    'This code expires in 10 minutes and can only be used once.',
    'If you did not request this code, please ignore this email or contact your tenant administrator.',
    '',
    '— Autonomous AI SRE Agent Security Team',
  ].join('\n');

  const htmlBody = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${subject}</title>
</head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background-color:#1e293b;border:1px solid #334155;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;background:linear-gradient(135deg,#064e3b,#0f172a);border-bottom:1px solid #334155;">
              <div style="font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#34d399;">
                Autonomous AI SRE Agent
              </div>
              <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;color:#ffffff;">
                ${heading}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#cbd5e1;">
                ${greeting}
              </p>
              <p style="margin:0 0 22px;font-size:14px;line-height:1.6;color:#cbd5e1;">
                ${actionText}
              </p>
              <div style="background-color:#0f172a;border:1px solid #10b981;border-radius:12px;padding:18px;text-align:center;margin:0 0 22px;">
                <div style="font-size:11px;text-transform:uppercase;letter-spacing:1.2px;color:#94a3b8;margin-bottom:6px;">
                  One-Time Verification Code
                </div>
                <div style="font-family:'Courier New',Courier,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:#34d399;">
                  ${params.code}
                </div>
              </div>
              <p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:#94a3b8;">
                This code expires in <strong style="color:#e2e8f0;">10 minutes</strong> and is valid for a single attempt sequence (up to 5 tries).
              </p>
              <p style="margin:0;font-size:12px;line-height:1.5;color:#64748b;">
                If you did not initiate this request, you can safely ignore this email. Never share this code with anyone.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 28px;background-color:#0f172a;border-top:1px solid #334155;font-size:11px;color:#64748b;text-align:center;">
              Autonomous AI SRE Agent · Security &amp; Access Control
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  if (host && user && pass) {
    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });

      await transporter.sendMail({
        from,
        to: params.to,
        subject,
        text: textBody,
        html: htmlBody,
      });
      return 'smtp';
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unknown SMTP error';
      console.error('[EMAIL OTP - SMTP ERROR]', detail);
      throw new AppError(`Failed to send OTP email via SMTP: ${detail}`, 502, 'SMTP_DELIVERY_ERROR');
    }
  }

  console.log(
    `[EMAIL OTP - DEV FALLBACK] Purpose=${params.purpose} | To=${params.to} | Code=${params.code} (expires in 10m)`
  );
  return 'console_dev';
}

export async function sendTenantRecoveryEmail(params: {
  to: string;
  fullName?: string;
  tenants: Array<{ name: string; slug: string; role: string }>;
}): Promise<'smtp' | 'console_dev'> {
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  const port = Number(process.env.SMTP_PORT || 587);
  const from = process.env.SMTP_FROM?.trim() || user || 'no-reply@sre-agent.local';

  const greeting = params.fullName ? `Hi ${params.fullName},` : 'Hello,';
  const lines = params.tenants.map(
    (t) => `- Organization: ${t.name} | Tenant Slug: ${t.slug} | Role: ${t.role}`
  );
  const textBody = [
    greeting,
    '',
    'Your email verification succeeded. Here are the organization(s) associated with your account:',
    '',
    ...lines,
    '',
    '— Autonomous AI SRE Agent Security Team',
  ].join('\n');

  const rowsHtml = params.tenants
    .map(
      (t) =>
        `<tr>
          <td style="padding:10px 12px;border-bottom:1px solid #334155;color:#f8fafc;font-weight:600;">${t.name}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #334155;font-family:'Courier New',Courier,monospace;color:#34d399;">${t.slug}</td>
          <td style="padding:10px 12px;border-bottom:1px solid #334155;color:#94a3b8;">${t.role}</td>
        </tr>`
    )
    .join('');

  const htmlBody = `
<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8" /></head>
<body style="margin:0;padding:0;background-color:#0f172a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#e2e8f0;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:540px;background-color:#1e293b;border:1px solid #334155;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;background:linear-gradient(135deg,#064e3b,#0f172a);border-bottom:1px solid #334155;">
              <div style="font-size:12px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:#34d399;">Autonomous AI SRE Agent</div>
              <h1 style="margin:6px 0 0;font-size:20px;font-weight:700;color:#ffffff;">Your Tenant Details</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 28px;">
              <p style="margin:0 0 14px;font-size:14px;color:#cbd5e1;">${greeting}</p>
              <p style="margin:0 0 18px;font-size:14px;color:#cbd5e1;">Here are the tenant organization(s) linked to your verified email address:</p>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#0f172a;border:1px solid #334155;border-radius:10px;font-size:13px;">
                <thead>
                  <tr style="text-align:left;color:#94a3b8;font-size:11px;text-transform:uppercase;">
                    <th style="padding:10px 12px;border-bottom:1px solid #334155;">Organization</th>
                    <th style="padding:10px 12px;border-bottom:1px solid #334155;">Tenant Slug</th>
                    <th style="padding:10px 12px;border-bottom:1px solid #334155;">Role</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`.trim();

  if (host && user && pass) {
    try {
      const transporter = nodemailer.createTransport({
        host,
        port,
        secure: port === 465,
        auth: { user, pass },
      });
      await transporter.sendMail({
        from,
        to: params.to,
        subject: 'Your Autonomous AI SRE Agent Tenant Name & Slug',
        text: textBody,
        html: htmlBody,
      });
      return 'smtp';
    } catch (err) {
      const detail = err instanceof Error ? err.message : 'Unknown SMTP error';
      throw new AppError(`Failed to send tenant recovery email via SMTP: ${detail}`, 502, 'SMTP_DELIVERY_ERROR');
    }
  }

  console.log(`[TENANT RECOVERY - DEV FALLBACK] To=${params.to} | Tenants=${JSON.stringify(params.tenants)}`);
  return 'console_dev';
}
