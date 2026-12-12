// Sends news posts by email through Resend. Run by .github/workflows/news-notify.yml.
//  - push: emails each post that this push added to assets/data/news.json (once it's live), to every subscriber.
//  - workflow_dispatch: emails one post (SLUG) to TO, an email address for a test, or "everyone".
//  - preview-test: run by .github/workflows/news-test.yml when .github/news-test.json changes on preview. Emails
//    a test of that post to TO (the TEST_EMAIL_TO secret), with pictures and links from the preview site (SITE).
// The email is .github/news-email.html with the post filled in.

import { existsSync, readFileSync } from 'node:fs';
import { execSync } from 'node:child_process';

const SITE = (process.env.SITE || 'https://avaru.racing').replace(/\/$/, '');
const SEGMENT_ID = 'a9065ad4-3782-4ed1-88d7-f3a39b6ebc8b'; // Resend > Audience > Segments > News subscribers
const FROM = 'Avaru Racing <updates@news.avaru.racing>';
const WAIT_MINUTES = 20; // how long to wait for a new post to be live before giving up

// Each post's "type" and its colour in the email. Keep in step with the site's categories and with
// .github/scripts/email-images.ps1, which draws each category's badge and button.
const CATEGORY_COLORS = {
  'Ship Reveal': '#51FFC9', 'Teaser': '#BC77FF', 'Race Results': '#F2B544', 'Race Preview': '#A8E25A',
  'Video': '#FF5C7A', 'Announcement': '#5AA9FF', 'Community': '#FF7AD9'
};
const DEFAULT_COLOR = '#5AA9FF';

const { RESEND_API_KEY, EVENT, BEFORE, SLUG, TO } = process.env;
if (!RESEND_API_KEY) fail('The RESEND_API_KEY repository secret is missing.');

const posts = JSON.parse(readFileSync('assets/data/news.json', 'utf8'));
let jobs; // [{ post, to, label }]  to: an address, or null for every subscriber. label: added to a test subject

if (EVENT === 'preview-test') {
  const req = JSON.parse(readFileSync('.github/news-test.json', 'utf8'));
  const post = posts.find((p) => p.slug === req.slug);
  if (!post) fail(`No post with the slug "${req.slug}" in assets/data/news.json.`);
  const to = (TO || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) fail('The TEST_EMAIL_TO repository secret is missing or not an email address.');
  jobs = req.allCategories
    ? Object.keys(CATEGORY_COLORS).map((type) => ({ post: { ...post, type }, to, label: type }))
    : [{ post, to }];
} else if (EVENT === 'workflow_dispatch') {
  const post = posts.find((p) => p.slug === (SLUG || '').trim());
  if (!post) fail(`No post with the slug "${SLUG}" in assets/data/news.json.`);
  const to = (TO || '').trim();
  if (to.toLowerCase() !== 'everyone' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) fail('"to" must be an email address or "everyone".');
  jobs = [{ post, to: to.toLowerCase() === 'everyone' ? null : to }];
} else {
  let before = [];
  if (BEFORE && !/^0+$/.test(BEFORE)) {
    try { before = JSON.parse(execSync(`git show ${BEFORE}:assets/data/news.json`, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })); }
    catch { before = []; } // the file didn't exist before this push
  }
  const seen = new Set(before.map((p) => p.slug));
  jobs = posts.filter((p) => !seen.has(p.slug) && p.notify !== false && !p.draft).map((post) => ({ post, to: null }));
}

if (!jobs.length) { console.log('No new posts to email.'); process.exit(0); }

const template = readFileSync('.github/news-email.html', 'utf8');
for (const { post, to, label } of jobs) {
  const url = new URL(post.url, SITE + '/').href;
  await waitUntilLive(post, url);
  const html = render(template, post, url);
  const text = `${post.title}\n\n${post.summary}\n\nRead it on the Avaru Racing site: ${url}\n`;
  if (to) {
    // A test to one address. Broadcast-only placeholders (the unsubscribe link) are filled with the site.
    await resend('/emails', { from: FROM, to: [to], subject: `[Test] ${post.title}${label ? ` (${label})` : ''}`, html: html.replaceAll('{{{RESEND_UNSUBSCRIBE_URL}}}', SITE), text });
    console.log(`Sent a test of "${post.title}"${label ? ` (${label})` : ''}.`); // the address stays out of the public log
  } else {
    const b = await resend('/broadcasts', {
      segment_id: SEGMENT_ID, from: FROM, name: `News: ${post.title}`, subject: post.title,
      html, text: text + '\nUnsubscribe: {{{RESEND_UNSUBSCRIBE_URL}}}\n', send: true
    });
    console.log(`Emailed "${post.title}" to the News subscribers segment (broadcast ${b.id}).`);
  }
}

async function waitUntilLive(post, url) {
  const until = Date.now() + WAIT_MINUTES * 60e3;
  for (;;) {
    try {
      const [page, feed] = await Promise.all([fetch(url), fetch(`${SITE}/assets/data/news.json?t=${Date.now()}`)]);
      if (page.ok && feed.ok && (await feed.text()).includes(`"${post.slug}"`)) return;
    } catch { /* not up yet */ }
    if (Date.now() > until) fail(`"${post.title}" wasn't live at ${url} after ${WAIT_MINUTES} minutes, so nothing was sent.`);
    console.log(`Waiting for ${url} to be live…`);
    await new Promise((r) => setTimeout(r, 20e3));
  }
}

function render(tpl, post, url) {
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const [y, m, d] = post.date.split('-');
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const image = post.image
    ? `<tr><td style="padding:0"><a href="${esc(url)}"><img src="${esc(new URL(post.image, SITE + '/').href)}" width="600" alt="" style="display:block;width:100%;height:auto;border:0"></a></td></tr>`
    : '';
  const accent = CATEGORY_COLORS[post.type] || DEFAULT_COLOR;
  // The badge and button are pictures (Gmail's dark mode would turn their navy text pale), drawn for each
  // category by .github/scripts/email-images.ps1. Their width is read from the PNG header.
  const slug = String(post.type || 'Announcement').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const pic = (name) => {
    const file = `assets/brand/email/${name}-${slug}.png`;
    if (!existsSync(file)) fail(`${file} is missing: add "${post.type}" to .github/scripts/email-images.ps1 and run it.`);
    return { src: `${SITE}/${file}`, width: readFileSync(file).readUInt32BE(16) / 2 };
  };
  const badge = pic('badge'), button = pic('button');
  const values = { title: esc(post.title), summary: esc(post.summary), type: esc(post.type), date: `${MONTHS[+m - 1]} ${+d}, ${y}`, url: esc(url), site: SITE, image, accent, badge: badge.src, badgeWidth: badge.width, button: button.src };
  return tpl.replace(/\{\{(\w+)\}\}/g, (all, k) => (k in values ? values[k] : all));
}

async function resend(path, body) {
  const res = await fetch(`https://api.resend.com${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json', 'User-Agent': 'avaru-news-notify/1.0' },
    body: JSON.stringify(body)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) fail(`Resend said ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

function fail(message) { console.error(message); process.exit(1); }
