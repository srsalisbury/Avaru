// Avaru news. Draws the news feed from assets/news.json and runs the subscribe boxes.
//   Feed:      <div class="av-news-grid" data-news-feed data-limit="3" data-exclude="slug"></div>
//   Subscribe: <form class="av-subscribe"> with an email input; posts to /api/subscribe (functions/api/subscribe.js)
//   Status:    <p class="av-sub-status" data-subscribe-status hidden></p> shows the result of a confirmation link
(function () {
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function day(d) { var p = d.split('-'); return MONTHS[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0]; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // Each post's "type" and its colour. The emails use the same list (.github/scripts/news-notify.mjs): change both.
  var CATEGORY_COLORS = {
    'Ship Reveal': '#51FFC9', 'Teaser': '#BC77FF', 'Race Results': '#F2B544', 'Race Preview': '#A8E25A',
    'Video': '#FF5C7A', 'Announcement': '#5AA9FF', 'Community': '#FF7AD9'
  };
  function card(p) {
    return '<a class="av-news-card" href="' + esc(p.url) + '" style="--cat:' + (CATEGORY_COLORS[p.type] || '#5AA9FF') + '">' +
      (p.image ? '<div class="av-news-img"><img src="' + esc(p.image) + '" alt="" loading="lazy"></div>' : '') +
      '<div class="av-news-body"><p class="av-news-meta">' + esc(p.type) + ' · <time datetime="' + esc(p.date) + '">' + day(p.date) + '</time></p>' +
      '<h3>' + esc(p.title) + '</h3><p class="av-news-sum">' + esc(p.summary) + '</p>' +
      '<span class="av-news-go">Read more →</span></div></a>';
  }

  var feeds = document.querySelectorAll('[data-news-feed]');
  if (feeds.length) {
    fetch('assets/news.json', { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (posts) {
        posts = posts.filter(function (p) { return !p.draft; })
          .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
        feeds.forEach(function (el) {
          var list = posts.filter(function (p) { return p.slug !== el.dataset.exclude; });
          if (el.dataset.limit) list = list.slice(0, +el.dataset.limit);
          var section = el.closest('[data-hide-if-empty]');
          if (section) section.hidden = !list.length;
          el.innerHTML = list.length ? list.map(card).join('') : '<p class="av-news-empty">No news yet. Check back soon.</p>';
        });
      })
      .catch(function () {
        feeds.forEach(function (el) { el.innerHTML = '<p class="av-news-empty">The news couldn\'t load. <a href="news.html">See all news</a>.</p>'; });
      });
  }

  document.querySelectorAll('form.av-subscribe').forEach(function (form) {
    var input = form.querySelector('input[type=email]'), button = form.querySelector('button'), msg = form.querySelector('.av-sub-msg');
    function say(text, kind) { msg.textContent = text; msg.className = 'av-sub-msg' + (kind ? ' av-' + kind : ''); }
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = input.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say('Please enter a valid email address.', 'err'); input.focus(); return; }
      button.disabled = true; say('Sending…');
      fetch('/api/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, website: form.elements.website ? form.elements.website.value : '' })
      })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok && d.ok, data: d }; }); })
        .then(function (res) {
          if (res.ok) { form.reset(); say('Almost there: check your inbox for a link to confirm your subscription.', 'ok'); }
          else say(res.data.error || 'That didn\'t go through. Please try again later.', 'err');
        })
        .catch(function () { say('That didn\'t go through. Please try again later.', 'err'); })
        .then(function () { button.disabled = false; });
    });
  });

  // After the confirmation link: news.html?subscribe=confirmed (or invalid / error)
  var status = document.querySelector('[data-subscribe-status]'), result = new URLSearchParams(location.search).get('subscribe');
  var TEXT = {
    confirmed: ['You\'re subscribed. New posts will come straight to your inbox.', 'ok'],
    invalid: ['That confirmation link has expired or isn\'t valid. Subscribe again below to get a new one.', 'err'],
    error: ['We couldn\'t confirm your subscription just now. Please try the link again in a few minutes.', 'err']
  };
  if (status && TEXT[result]) {
    status.textContent = TEXT[result][0];
    status.className = 'av-sub-status av-' + TEXT[result][1];
    status.hidden = false;
  }
})();
