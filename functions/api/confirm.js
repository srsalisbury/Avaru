// GET /api/confirm?e=<email>&x=<expiry>&s=<signature>   (the link in the email from functions/api/subscribe.js)
// Checks the link, then adds the address to the News subscribers segment in Resend and sends the visitor to
// news.html?subscribe=confirmed (or =invalid / =error). Resend handles unsubscribing from the news emails.

const SEGMENT_ID = 'a9065ad4-3782-4ed1-88d7-f3a39b6ebc8b'; // Resend > Audience > Segments > News subscribers

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const done = (result) => Response.redirect(`${url.origin}/news.html?subscribe=${result}#subscribe`, 303);

  const email = String(url.searchParams.get('e') || '').trim().toLowerCase();
  const expires = Number(url.searchParams.get('x'));
  const signature = url.searchParams.get('s') || '';
  if (!env.RESEND_API_KEY) return done('error');
  if (!email || !expires || Date.now() > expires) return done('invalid');
  if (!(await same(signature, await sign(env.RESEND_API_KEY, `${email}|${expires}`)))) return done('invalid');

  const api = (path, method, body) => fetch(`https://api.resend.com${path}`, {
    method,
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'avaru-website/1.0' },
    body: body ? JSON.stringify(body) : undefined
  });

  // New contact: create it, already in the segment.
  const created = await api('/contacts', 'POST', { email, unsubscribed: false, segments: [{ id: SEGMENT_ID }] });
  if (created.ok) return done('confirmed');
  const createError = `${created.status} ${await created.text()}`;

  // Creating failed. If the contact already exists (perhaps unsubscribed before), resubscribe it and make sure
  // it's in the segment. If it doesn't exist, the create error above is the real problem.
  const id = encodeURIComponent(email);
  const update = await api(`/contacts/${id}`, 'PATCH', { unsubscribed: false });
  if (!update.ok) {
    console.log('Resend: create contact failed:', createError, '| update failed:', update.status, await update.text());
    return done('error');
  }
  const add = await api(`/contacts/${id}/segments/${SEGMENT_ID}`, 'POST');
  if (!add.ok && add.status !== 409 && add.status !== 422) {
    console.log('Resend: add to segment failed:', add.status, await add.text());
    return done('error');
  }
  return done('confirmed');
}

async function sign(secret, message) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(message)));
  return btoa(String.fromCharCode(...mac)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Compare without stopping at the first difference.
async function same(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
