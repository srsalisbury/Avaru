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
  const origin = new URL(request.url).origin;
  const link = `${origin}/api/confirm?e=${encodeURIComponent(email)}&x=${expires}&s=${signature}`;

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'avaru-website/1.0' },
    body: JSON.stringify({
      from: FROM,
      to: [email],
      subject: 'Confirm your Avaru Racing news subscription',
      html: confirmHtml(link, origin),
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

// A soft light body, in the same style as the post emails (.github/news-email.html): mint and violet sit on navy.
function confirmHtml(link, origin) {
  return `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light dark"><meta name="supported-color-schemes" content="light dark"><style>@media (prefers-color-scheme: dark){.av-bg{background:#0C0D1D !important}.av-card{background:#1B1D38 !important}.av-title{color:#ECEDF7 !important}.av-text{color:#B8BBD6 !important}}</style></head><body class="av-bg" style="margin:0;padding:0;background:#D8DBE5">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="av-bg" style="background:#D8DBE5"><tr><td align="center" style="padding:32px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" class="av-card" style="max-width:560px;background:#F4F5F9;border-radius:6px;overflow:hidden">
<tr><td style="padding:22px 36px;background:#14152A"><img src="${origin}/assets/brand/email-logo.png" width="150" height="52" alt="Avaru Racing" style="display:block;width:150px;height:52px;border:0"></td></tr>
<tr><td style="height:4px;line-height:4px;font-size:0;background:#51FFC9"><img src="${origin}/assets/brand/email/gradient-bar.png" width="560" height="4" alt="" style="display:block;width:100%;height:4px;border:0"></td></tr>
<tr><td class="av-title" style="padding:30px 36px 0;font-family:Arial,Helvetica,sans-serif;font-size:24px;line-height:1.3;font-weight:bold;color:#14152A">Confirm your subscription</td></tr>
<tr><td class="av-text" style="padding:12px 36px 28px;font-family:Arial,Helvetica,sans-serif;font-size:16px;line-height:1.6;color:#363A52">Tap the button to start getting Avaru Racing news by email: announcements, teasers and updates from the team.</td></tr>
<tr><td style="padding:0 36px 28px"><a href="${link}" style="text-decoration:none"><img src="${origin}/assets/brand/email/button-confirm.png" width="285" height="48" alt="Confirm subscription" style="display:block;border:0;color:#14152A;font-family:'Arial Black',Arial,sans-serif;font-size:14px;font-weight:900"></a></td></tr>
<tr><td style="padding:18px 36px;background:#14152A;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#8B8FB5">The link works for ${LINK_DAYS} days. If you didn't ask for this, ignore this email and you won't be subscribed.</td></tr>
</table></td></tr></table></body></html>`;
}
