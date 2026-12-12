// POST /api/subscribe  { email }
// Sends a "confirm your subscription" email. Only after the link in it is opened (functions/api/confirm.js)
// does the address join the News subscribers segment in Resend, so nobody can sign up someone else.
// Needs the RESEND_API_KEY secret (Cloudflare Pages > Settings > Variables and secrets).

const FROM = 'Avaru Racing <updates@news.avaru.racing>';
const LINK_DAYS = 7;

export async function onRequestPost({ request, env }) {
  let body = {};
  try { body = await request.json(); } catch { /* handled below */ }
  const email = String(body.email || '').trim().toLowerCase();

  // A hidden "website" field that people never see; bots fill it in.
  if (body.website) return reply({ ok: true });
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return reply({ ok: false, error: 'Please enter a valid email address.' }, 400);
  }
  if (!env.RESEND_API_KEY) {
    return reply({ ok: false, error: 'Subscriptions aren\'t open yet. Please check back soon.' }, 503);
  }

  const expires = Date.now() + LINK_DAYS * 864e5;
  const signature = await sign(env.RESEND_API_KEY, `${email}|${expires}`);
  const link = `${new URL(request.url).origin}/api/confirm?e=${encodeURIComponent(email)}&x=${expires}&s=${signature}`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: FROM,
      to: [email],
      subject: 'Confirm your Avaru Racing news subscription',
      html: confirmHtml(link),
      text: `Confirm your subscription to Avaru Racing news:\n\n${link}\n\nThe link works for ${LINK_DAYS} days. If you didn't ask for this, ignore this email and you won't be subscribed.`
    })
  });
  if (!res.ok) {
    console.log('Resend error', res.status, await res.text());
    return reply({ ok: false, error: 'We couldn\'t send the confirmation email. Please try again later.' }, 502);
  }
  return reply({ ok: true });
}

function reply(data, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// HMAC-SHA256 of the message, keyed with the API key, as URL-safe base64. confirm.js checks it the same way.
async function sign(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function confirmHtml(link) {
  return `<!doctype html><html><body style="margin:0;padding:0;background:#14152A">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#14152A"><tr><td align="center" style="padding:40px 16px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#1B1D38;border:1px solid #262948;border-radius:4px">
<tr><td style="padding:36px 36px 8px;font-family:Arial,Helvetica,sans-serif;font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#51FFC9">Avaru Racing news</td></tr>
<tr><td style="padding:0 36px;font-family:Arial,Helvetica,sans-serif;font-size:24px;line-height:1.3;color:#ECEDF7">Confirm your subscription</td></tr>
<tr><td style="padding:16px 36px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#B8BBD6">Tap the button to start getting Avaru Racing news by email: announcements, teasers and updates from the team.</td></tr>
<tr><td style="padding:0 36px 32px"><a href="${link}" style="display:inline-block;padding:16px 26px;background:#51FFC9;color:#14152A;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;text-decoration:none;border-radius:2px">Confirm subscription</a></td></tr>
<tr><td style="padding:0 36px 36px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:1.6;color:#8B8FB5">The link works for ${LINK_DAYS} days. If you didn't ask for this, ignore this email and you won't be subscribed.</td></tr>
</table></td></tr></table></body></html>`;
}
