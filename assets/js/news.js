// Avaru news. Draws the news feed from assets/data/news.json and runs the subscribe boxes.
//   Feed:      <div class="av-news-grid" data-news-feed data-limit="3" data-exclude="slug"></div>
//   Subscribe: <form class="av-subscribe"> with an email input; posts to /api/subscribe (functions/api/subscribe.js)
//   Status:    <p class="av-sub-status" data-subscribe-status hidden></p> shows the result of a confirmation link
(function () {
  // The site root, worked out from this file (assets/js/news.js), so links work from pages in any folder.
  var ROOT = new URL('../../', document.currentScript.src).href;
  function at(path) { return new URL(path, ROOT).href; }
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function day(d) { var p = d.split('-'); return MONTHS[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0]; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  // Each post's "type" and its colour. The emails use the same list (.github/scripts/news-notify.mjs): change both.
  var CATEGORY_COLORS = {
    'Ship Reveal': '#51FFC9', 'Teaser': '#BC77FF', 'Race Results': '#F2B544', 'Race Preview': '#A8E25A',
    'Video': '#FF5C7A', 'Announcement': '#5AA9FF', 'Community': '#FF7AD9'
  };
  function card(p) {
    return '<a class="av-news-card" href="' + esc(at(p.url)) + '" style="--cat:' + (CATEGORY_COLORS[p.type] || '#5AA9FF') + '">' +
      (p.image ? '<div class="av-news-img"><img src="' + esc(at(p.image)) + '" alt="" loading="lazy"><span class="av-news-badge" aria-hidden="true">' + esc(p.type) + '</span></div>' : '') +
      '<div class="av-news-body"><p class="av-news-meta">' + esc(p.type) + ' · <time datetime="' + esc(p.date) + '">' + day(p.date) + '</time></p>' +
      '<h3>' + esc(p.title) + '</h3><p class="av-news-sum">' + esc(p.summary) + '</p>' +
      '<span class="av-news-go">Read more →</span></div></a>';
  }

  var feeds = document.querySelectorAll('[data-news-feed]');
  // A banner that always shows the newest post: <a data-news-latest> with [data-latest-type] and [data-latest-title] inside.
  var latest = document.querySelector('[data-news-latest]');
  if (feeds.length || latest) {
    fetch(at('assets/data/news.json'), { cache: 'no-cache' })
      .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then(function (posts) {
        posts = posts.filter(function (p) { return !p.draft; })
          .sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
        if (latest && posts[0]) {
          var p = posts[0], t = latest.querySelector('[data-latest-type]');
          latest.href = at(p.url);
          t.textContent = p.type; t.style.color = CATEGORY_COLORS[p.type] || '#5AA9FF';
          latest.querySelector('[data-latest-title]').textContent = p.title;
        }
        feeds.forEach(function (el) {
          var list = posts.filter(function (p) { return p.slug !== el.dataset.exclude; });
          if (el.dataset.limit) list = list.slice(0, +el.dataset.limit);
          var section = el.closest('[data-hide-if-empty]');
          if (section) section.hidden = !list.length;
          el.innerHTML = list.length ? list.map(card).join('') : '<p class="av-news-empty">No news yet. Check back soon.</p>';
        });
      })
      .catch(function () {
        feeds.forEach(function (el) { el.innerHTML = '<p class="av-news-empty">The news couldn\'t load. <a href="' + at('news.html') + '">See all news</a>.</p>'; });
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

  // Photo slideshows: <div class="av-carousel" data-carousel aria-label="..."><div class="av-car-track"><img>...</div></div>
  // Moves on by itself every few seconds (not while hovered, focused or off-screen, nor with reduced motion);
  // arrow buttons, dots, the keyboard's arrow keys and swiping move it by hand.
  var still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.querySelectorAll('[data-carousel]').forEach(function (box) {
    var track = box.querySelector('.av-car-track'), slides = track.children, n = slides.length, at = 0, timer = null, paused = false;
    if (n < 2) return;
    box.setAttribute('role', 'region'); box.setAttribute('aria-roledescription', 'slideshow'); box.tabIndex = 0;
    var prev = document.createElement('button'), next = document.createElement('button'), dots = document.createElement('div');
    prev.type = next.type = 'button'; prev.className = 'av-car-btn av-car-prev'; next.className = 'av-car-btn av-car-next';
    prev.setAttribute('aria-label', 'Previous photo'); next.setAttribute('aria-label', 'Next photo');
    prev.innerHTML = '<span aria-hidden="true">‹</span>'; next.innerHTML = '<span aria-hidden="true">›</span>';
    dots.className = 'av-car-dots';
    for (var i = 0; i < n; i++) {
      var d = document.createElement('button'); d.type = 'button'; d.setAttribute('aria-label', 'Photo ' + (i + 1) + ' of ' + n);
      d.addEventListener('click', (function (k) { return function () { go(k); restart(); }; })(i)); dots.appendChild(d);
    }
    box.appendChild(prev); box.appendChild(next); box.appendChild(dots);
    function go(k) {
      at = (k + n) % n;
      track.style.transform = 'translateX(' + (-100 * at) + '%)';
      for (var j = 0; j < n; j++) { slides[j].setAttribute('aria-hidden', j === at ? 'false' : 'true'); dots.children[j].setAttribute('aria-current', j === at ? 'true' : 'false'); }
    }
    function restart() { clearInterval(timer); timer = null; if (!still && !paused) timer = setInterval(function () { go(at + 1); }, 5000); }
    function pause(p) { paused = p; restart(); }
    prev.addEventListener('click', function () { go(at - 1); restart(); });
    next.addEventListener('click', function () { go(at + 1); restart(); });
    box.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') { go(at - 1); restart(); } if (e.key === 'ArrowRight') { go(at + 1); restart(); } });
    box.addEventListener('mouseenter', function () { pause(true); });
    box.addEventListener('mouseleave', function () { pause(box.contains(document.activeElement)); });
    box.addEventListener('focusin', function () { pause(true); });
    box.addEventListener('focusout', function (e) { if (!box.contains(e.relatedTarget)) pause(box.matches(':hover')); });
    document.addEventListener('visibilitychange', function () { pause(document.hidden); });
    var x0 = null;
    track.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
    track.addEventListener('touchend', function (e) {
      if (x0 === null) return; var dx = e.changedTouches[0].clientX - x0; x0 = null;
      if (Math.abs(dx) > 40) { go(at + (dx < 0 ? 1 : -1)); restart(); }
    }, { passive: true });
    go(0); restart();
  });
})();
