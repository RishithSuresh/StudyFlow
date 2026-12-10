import { toNodeHandler } from 'better-auth/node';
import { auth, isPasswordResetDeliveryConfigured } from '../../server/auth.js';

const handler = toNodeHandler(auth);

export default function authHandler(req, res) {
  if (req.url && !req.url.startsWith('/api/auth')) {
    const rawMatch = req.query?.match || req.query?.all || '';
    const matchStr = Array.isArray(rawMatch) ? rawMatch.join('/') : String(rawMatch);
    if (matchStr) {
      const qs = req.url.includes('?') ? '?' + req.url.split('?')[1] : '';
      req.url = '/api/auth/' + matchStr.replace(/^\/+/, '') + qs;
    } else if (req.url.startsWith('/auth')) {
      req.url = '/api' + req.url;
    } else {
      req.url = '/api/auth' + (req.url.startsWith('/') ? req.url : '/' + req.url);
    }
  }

  const pathname = (req.url || '').split('?')[0];
  if (req.method === 'POST' && pathname === '/api/auth/request-password-reset' && !isPasswordResetDeliveryConfigured()) {
    res.statusCode = 503;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      error: 'EMAIL_NOT_CONFIGURED',
      message: 'Password reset emails are not configured on this server yet. Add SMTP_USER + SMTP_PASS (or RESEND_API_KEY) in Vercel Environment Variables and redeploy.'
    }));
    return;
  }

  return handler(req, res);
}
