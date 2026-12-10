import './env.js';
import { betterAuth } from 'better-auth';
import nodemailer from 'nodemailer';
import { Pool } from 'pg';

if (!process.env.DATABASE_URL) {
  throw new Error('DATABASE_URL is required. Copy .env.example to .env and configure Neon.');
}
if (!process.env.BETTER_AUTH_SECRET || process.env.BETTER_AUTH_SECRET.length < 32) {
  throw new Error('BETTER_AUTH_SECRET must contain at least 32 characters.');
}

const database = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_URL.includes('localhost')
    ? false
    : { rejectUnauthorized: false }
});

const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
const envAuthUrl = process.env.BETTER_AUTH_URL?.trim();
const resolvedBaseURL = (process.env.VERCEL && (!envAuthUrl || envAuthUrl.includes('localhost')) && vercelHost)
  ? `https://${vercelHost}`
  : envAuthUrl;

const configuredOrigins = [
  process.env.FRONTEND_ORIGIN,
  resolvedBaseURL,
  process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null,
  process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null,
  'http://localhost:5173',
  'http://localhost:3000'
].filter(Boolean);

function escapeHtml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function resolveEmailTransportConfig() {
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASS?.trim();
  const smtpHostEnv = process.env.SMTP_HOST?.trim();
  const isGmailUser = Boolean(smtpUser && /@(gmail|googlemail)\.com$/i.test(smtpUser));
  const smtpHost = smtpHostEnv || (isGmailUser ? 'smtp.gmail.com' : '');

  if (smtpHost && smtpUser && smtpPass) {
    const port = Number(process.env.SMTP_PORT || (smtpHost === 'smtp.gmail.com' ? 465 : 587));
    const secure = process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465;
    const from = process.env.RESET_EMAIL_FROM?.trim() || process.env.EMAIL_FROM?.trim() || `StudyFlow <${smtpUser}>`;
    return {
      mode: 'smtp',
      host: smtpHost,
      port,
      secure,
      user: smtpUser,
      pass: smtpPass,
      from
    };
  }

  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  if (resendApiKey) {
    const from = process.env.RESET_EMAIL_FROM?.trim() || process.env.EMAIL_FROM?.trim() || 'StudyFlow <onboarding@resend.dev>';
    return {
      mode: 'resend',
      apiKey: resendApiKey,
      from
    };
  }

  const isLocalDev = process.env.NODE_ENV !== 'production' && !process.env.VERCEL;
  if (isLocalDev) {
    return { mode: 'dev-console' };
  }

  return { mode: 'none' };
}

export function isPasswordResetDeliveryConfigured() {
  return resolveEmailTransportConfig().mode !== 'none';
}

async function sendPasswordResetEmail({ user, url }) {
  const config = resolveEmailTransportConfig();
  const subject = 'Reset your StudyFlow password';
  const text = `Hi ${user.name || 'there'},\n\nUse the link below to reset your StudyFlow password (valid for 1 hour):\n\n${url}\n\nIf you did not request this, you can safely ignore this email.`;
  const html = `<p>Hi ${escapeHtml(user.name || 'there')},</p><p>Click the link below to reset your StudyFlow password (valid for 1 hour):</p><p><a href="${escapeHtml(url)}">Reset StudyFlow Password</a></p><p style="word-break:break-all;">${escapeHtml(url)}</p><p>If you did not request this, you can safely ignore this email.</p>`;

  if (config.mode === 'smtp') {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: { user: config.user, pass: config.pass }
    });
    await transporter.sendMail({
      from: config.from,
      to: user.email,
      subject,
      text,
      html
    });
    return;
  }

  if (config.mode === 'resend') {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${config.apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: config.from,
        to: user.email,
        subject,
        text,
        html
      })
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      const message = `Failed to send password reset email (${response.status}): ${errorText || response.statusText}`;
      console.error('[StudyFlow Auth]', message);
      throw new Error(message);
    }
    return;
  }

  if (config.mode === 'dev-console') {
    console.info(`\n[StudyFlow Auth] Password reset link (valid 1 hour): ${url}\n`);
    return;
  }

  throw new Error('Password reset email delivery is not configured on the server.');
}

export const auth = betterAuth({
  database,
  baseURL: resolvedBaseURL,
  secret: process.env.BETTER_AUTH_SECRET,
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: false,
    sendResetPassword: sendPasswordResetEmail,
    onPasswordReset: async ({ user }) => {
      await database.query('DELETE FROM session WHERE "userId" = $1', [user.id]);
    }
  },
  trustedOrigins: [
    ...configuredOrigins,
    (origin) => !origin || origin.endsWith('.vercel.app') || origin.includes('localhost') || origin.includes('127.0.0.1')
  ]
});
