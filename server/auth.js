import './env.js';
import { betterAuth } from 'better-auth';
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

const configuredOrigins = [
  process.env.FRONTEND_ORIGIN,
  process.env.BETTER_AUTH_URL,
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

async function sendPasswordResetEmail({ user, url }) {
  const resendApiKey = process.env.RESEND_API_KEY?.trim();
  const emailFrom = process.env.RESET_EMAIL_FROM?.trim() || process.env.EMAIL_FROM?.trim();

  if (resendApiKey && emailFrom) {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendApiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: emailFrom,
        to: user.email,
        subject: 'Reset your StudyFlow password',
        text: `Hi ${user.name || 'there'},\n\nUse the link below to reset your StudyFlow password (valid for 1 hour):\n\n${url}\n\nIf you did not request this, you can safely ignore this email.`,
        html: `<p>Hi ${escapeHtml(user.name || 'there')},</p><p>Click the link below to reset your StudyFlow password (valid for 1 hour):</p><p><a href="${escapeHtml(url)}">Reset StudyFlow Password</a></p><p style="word-break:break-all;">${escapeHtml(url)}</p><p>If you did not request this, you can safely ignore this email.</p>`
      })
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => '');
      throw new Error(`Failed to send password reset email (${response.status}): ${errorText || response.statusText}`);
    }
    return;
  }

  const isLocalDev = process.env.NODE_ENV !== 'production' && !process.env.VERCEL;
  if (isLocalDev) {
    console.info(`\n[StudyFlow Auth] Password reset link (valid 1 hour): ${url}\n`);
    return;
  }

  throw new Error('Password reset email delivery is not configured on the server.');
}

export const auth = betterAuth({
  database,
  baseURL: process.env.BETTER_AUTH_URL,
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
