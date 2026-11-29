/* Inhalte aus daten/*.json (gepflegt über /verwaltung/) in die Seiten einsetzen.
   - Startseite: Vorschau-Bildfolge (#vorschau), Nächste Auktion, „Bereits versteigert“, neue Journal-Beiträge als Karten
   - journal.html: neue Beiträge oben in der Liste und im Inhaltsverzeichnis */
(function () {
  'use strict';
  var MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Bildpfad aus dem CMS („/bilder/uploads/x.webp“) relativ zur Seite machen
  function pfad(p) {
    p = String(p || '').trim();
    if (/^(https?:)?\/\//.test(p)) return p;
    return p.replace(/^\/+/, '');
  }
  // Für eigene Bilder mit Endung -2000 gibt es -960/-1440-Varianten
  function srcset(p) {
    var m = /^(.*)-2000\.(jpe?g|webp)$/.exec(p);
    return m ? m[1] + '-960.' + m[2] + ' 960w, ' + m[1] + '-1440.' + m[2] + ' 1440w, ' + p + ' 2000w' : '';
  }
  function datum(d, lang) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || '');
    if (!m) return esc(d || '');
    return lang ? (+m[3]) + '. ' + MONATE[m[2] - 1] + ' ' + m[1] : m[3] + '.' + m[2] + '.' + m[1];
  }
  function monat(d) {
    var m = /^(\d{4})-(\d{2})/.exec(d || '');
    return m ? MONATE[m[2] - 1] + ' ' + m[1] : '';
  }
  function slug(b) {
    var t = String(b.titel || 'beitrag').toLowerCase()
      .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
      .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
    return (b.datum ? String(b.datum).slice(0, 10) + '-' : '') + t;
  }
  // Kleiner Markdown-Wandler: Absätze, ## / ### Zwischenüberschriften, **fett**, *kursiv*, [Link](url), Listen
  function inline(s) {
    return esc(s)
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/(^|[^*])\*([^*\s][^*]*?)\*/g, '$1<em>$2</em>')
      .replace(/\[([^\]]+)\]\(((?:https?:\/\/|mailto:|\/|[a-z0-9])[^)\s]*)\)/gi, function (_, t, u) {
        var ext = /^https?:/i.test(u);
        return '<a href="' + u + '"' + (ext ? ' target="_blank" rel="noopener"' : '') + '>' + t + '</a>';
      });
  }
  function md(s) {
    var out = [], blocks = String(s || '').replace(/\r/g, '').split(/\n{2,}/);
    blocks.forEach(function (b) {
      b = b.trim();
      if (!b) return;
      var h = /^#{2,4}\s+(.*)$/.exec(b);
      if (h && b.indexOf('\n') < 0) { out.push('<h3 class="j-sub">' + inline(h[1]) + '</h3>'); return; }
      if (/^[-*]\s+/.test(b)) {
        out.push('<ul class="j-ul">' + b.split(/\n(?=[-*]\s+)/).map(function (li) {
          return '<li>' + inline(li.replace(/^[-*]\s+/, '')) + '</li>';
        }).join('') + '</ul>');
        return;
      }
      out.push('<p>' + inline(b).replace(/\n/g, '<br>') + '</p>');
    });
    return out.join('');
  }
  function laden(name) {
    return fetch('daten/' + name + '.json', { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(r.status);
      return r.json();
    });
  }
  function journalSortiert(d) {
    return ((d && d.beitraege) || []).filter(function (b) { return b && b.titel; })
      .sort(function (a, b) { return String(b.datum || '').localeCompare(String(a.datum || '')); });
  }

  /* ---------- Startseite: Vorschau-Bildfolge ---------- */
  function vorschau(d) {
    var hero = document.getElementById('vorschau');
    var objekte = ((d && d.objekte) || []).filter(function (o) { return o && o.bild; });
    var set = function (k, v) { document.querySelectorAll('[data-v="' + k + '"]').forEach(function (el) { el.textContent = v; }); };
    if (d && d.auktion_titel) set('auktion_titel', d.auktion_titel);
    if (d && d.auktion_datum) set('auktion_datum', d.auktion_datum);
    if (d && d.auktion_info) set('auktion_info', d.auktion_info);
    if (!hero || !objekte.length) return;
    var box = hero.querySelector('.hs-slides'), erstes = box.querySelector('img');
    var kopf = 'Vorschau · ' + [d.auktion_titel, d.auktion_datum].filter(Boolean).join(' · ');
    hero.querySelector('[data-h="kopf"]').textContent = kopf;
    // Bilder aufbauen (erstes vorhandenes Bild wiederverwenden, wenn es passt)
    var imgs = objekte.map(function (o, k) {
      var src = pfad(o.bild), img;
      if (k === 0 && erstes && erstes.getAttribute('src').replace(/-\d+\.jpg$/, '') === src.replace(/-\d+\.jpg$/, '')) {
        img = erstes;
      } else {
        img = document.createElement('img');
        img.decoding = 'async';
        img.dataset.src = src;
        var ss = srcset(src);
        if (ss) { img.dataset.srcset = ss; img.sizes = '(min-width: 1440px) 1360px, calc(100vw - 32px)'; }
        img.width = 2000; img.height = 1250;
        box.appendChild(img);
      }
      img.className = 'hs-hero-img' + (k === 0 ? ' is-on' : '');
      img.alt = o.alt || o.titel || '';
      return img;
    });
    if (erstes && imgs.indexOf(erstes) < 0) erstes.remove();
    if (imgs[0].dataset.src) laden1(imgs[0]);
    var cap = hero.querySelector('.hs-hero-t'), los = hero.querySelector('[data-h="los"]');
    var navi = hero.querySelector('.hs-hero-nav'), i = 0, n = objekte.length;
    function laden1(img) {
      if (!img.dataset.src) return;
      if (img.dataset.srcset) img.srcset = img.dataset.srcset;
      img.src = img.dataset.src;
      delete img.dataset.src;
    }
    function text(k) {
      var o = objekte[k];
      cap.innerHTML = '<span class="hs-hero-tt">' + esc(o.titel || '') + '</span>' + (o.details ? '<span class="hs-hero-td">' + esc(o.details) + '</span>' : '');
      los.textContent = [o.los ? 'Los ' + o.los : '', o.preis || ''].filter(Boolean).join(' · ');
    }
    text(0);
    if (n < 2) { navi.hidden = true; return; }
    var still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    navi.innerHTML = '<button type="button" class="hs-hb" data-r="-1" aria-label="Vorheriges Objekt">←</button>' +
      '<div class="hs-segs">' + objekte.map(function (o, k) {
        return '<button type="button" class="hs-seg" aria-label="Objekt ' + (k + 1) + ' von ' + n + ': ' + esc(o.titel || '') + '"><i></i></button>';
      }).join('') + '</div>' +
      '<button type="button" class="hs-hb" data-r="1" aria-label="Nächstes Objekt">→</button>';
    var segs = [].slice.call(navi.querySelectorAll('.hs-seg'));
    function zeige(k) {
      i = (k + n) % n;
      laden1(imgs[i]); laden1(imgs[(i + 1) % n]);
      imgs.forEach(function (im, j) { im.classList.toggle('is-on', j === i); });
      segs.forEach(function (s, j) {
        s.classList.toggle('is-done', j < i);
        s.classList.remove('is-on');
        s.setAttribute('aria-current', j === i ? 'true' : 'false');
      });
      void segs[i].offsetWidth; // Animation neu starten
      segs[i].classList.add('is-on');
      text(i);
    }
    segs.forEach(function (s, j) {
      s.addEventListener('click', function () { zeige(j); });
      s.querySelector('i').addEventListener('animationend', function () { if (j === i) zeige(i + 1); });
    });
    navi.querySelectorAll('.hs-hb').forEach(function (b) {
      b.addEventListener('click', function () { zeige(i + +b.dataset.r); });
    });
    if (still) hero.classList.add('is-still');
    var pause = function (v) { hero.classList.toggle('is-paused', v); };
    hero.addEventListener('mouseenter', function () { pause(true); });
    hero.addEventListener('mouseleave', function () { pause(false); });
    hero.addEventListener('focusin', function () { pause(true); });
    hero.addEventListener('focusout', function () { pause(false); });
    hero.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowLeft') zeige(i - 1);
      if (e.key === 'ArrowRight') zeige(i + 1);
    });
    // Wischen (Finger/Maus) auf dem Bild
    var sx = null, sy = 0;
    box.addEventListener('pointerdown', function (e) { sx = e.clientX; sy = e.clientY; });
    box.addEventListener('pointerup', function (e) {
      if (sx === null) return;
      var dx = e.clientX - sx, dy = e.clientY - sy; sx = null;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) zeige(i + (dx < 0 ? 1 : -1));
    });
    box.addEventListener('pointercancel', function () { sx = null; });
    zeige(0);
  }

  /* ---------- Startseite: Bereits versteigert ---------- */
  function ergebnisse(d) {
    var track = document.querySelector('.hs-lots');
    var lose = ((d && d.lose) || []).filter(function (l) { return l && l.bild; });
    if (!track || !lose.length) return;
    var html = lose.map(function (l) {
      return '<figure class="hs-lot"><img src="' + esc(pfad(l.bild)) + '" alt="' + esc(l.alt || l.titel || '') + '" width="840" height="560" loading="lazy" decoding="async">' +
        '<figcaption><span class="hs-lot-t">' + esc(l.titel || '') + '</span>' +
        (l.details ? '<span class="hs-lot-d">' + esc(l.details) + '</span>' : '') +
        '<span class="hs-lot-p"><strong>' + esc(l.zuschlag || '') + '</strong><span>' + (l.datum ? datum(l.datum) : '') + '</span></span></figcaption></figure>';
    }).join('');
    // zweimal hintereinander für das endlose Laufband
    track.innerHTML = '<div class="hs-lots-set">' + html + '</div><div class="hs-lots-set" aria-hidden="true">' + html.replace(/alt="[^"]*"/g, 'alt=""') + '</div>';
    if (d.hinweis) document.querySelectorAll('[data-v="ergebnis_hinweis"]').forEach(function (el) { el.textContent = d.hinweis; });
    if (window.hsLaufband) window.hsLaufband();
  }

  /* ---------- Journal-Karten auf der Startseite ---------- */
  function journalKarten(d) {
    var grid = document.querySelector('[data-journal-karten]');
    var neu = journalSortiert(d).slice(0, 3);
    if (!grid || !neu.length) return;
    var karten = neu.map(function (b) {
      var url = 'journal.html#' + slug(b);
      var a = document.createElement('article');
      a.className = 'hs-jk';
      a.innerHTML = (b.bild ? '<a href="' + url + '" class="hs-jk-img"><img src="' + esc(pfad(b.bild)) + '" alt="' + esc(b.bild_alt || '') + '" loading="lazy" decoding="async" width="780" height="520"></a>' : '') +
        '<span class="hs-jk-k">' + esc([b.rubrik, monat(b.datum)].filter(Boolean).join(' · ')) + '</span>' +
        '<h4><a href="' + url + '">' + esc(b.titel) + '</a></h4>' +
        (b.kurztext ? '<p>' + esc(b.kurztext) + '</p>' : '') +
        (b.quelle ? '<span class="hs-jk-q">' + esc(b.quelle) + '</span>' : '') +
        '<a href="' + url + '" class="hs-jk-more">Weiterlesen →</a>';
      return a;
    });
    // Neue Beiträge vorne einreihen, insgesamt bleiben es drei Karten
    karten.reverse().forEach(function (k) { grid.insertBefore(k, grid.firstElementChild); });
    while (grid.children.length > 3) grid.lastElementChild.remove();
  }

  /* ---------- journal.html ---------- */
  function journalSeite(d) {
    var liste = document.querySelector('main.j-list'), toc = document.querySelector('.j-toc');
    var neu = journalSortiert(d);
    if (!liste || !neu.length) return;
    var frag = document.createDocumentFragment();
    neu.forEach(function (b) {
      var a = document.createElement('article');
      a.className = 'j-art';
      a.id = slug(b);
      var kicker = [b.rubrik, b.quelle, datum(b.datum, true)].filter(Boolean).join(' · ');
      a.innerHTML = '<p class="j-kicker">' + esc(kicker) + '</p>' +
        '<h2 class="j-title">' + esc(b.titel) + '</h2>' +
        (b.untertitel ? '<p class="j-dek">' + esc(b.untertitel) + '</p>' : '') +
        (b.autor ? '<p class="j-by">Von <strong>' + esc(b.autor) + '</strong></p>' : '') +
        (b.kurztext ? '<p class="j-lead">' + esc(b.kurztext) + '</p>' : '') +
        (b.bild ? '<figure class="j-fig j-fig-wide"><img src="' + esc(pfad(b.bild)) + '" alt="' + esc(b.bild_alt || '') + '" loading="lazy" decoding="async">' +
          (b.bildunterschrift ? '<figcaption>' + esc(b.bildunterschrift) + '</figcaption>' : '') + '</figure>' : '') +
        md(b.text) +
        (b.quelle ? '<p class="j-source">Quelle: ' + esc(b.quelle) + (b.datum ? ', ' + datum(b.datum, true) : '') + '</p>' : '') +
        '<a class="j-top" href="#uebersicht">↑ Zur Übersicht</a>';
      frag.appendChild(a);

      if (toc) {
        var jahr = String(b.datum || '').slice(0, 4) || 'Neu';
        var gruppe = [].slice.call(toc.querySelectorAll('.j-year')).filter(function (g) { return g.querySelector('h2').textContent.trim() === jahr; })[0];
        if (!gruppe) {
          gruppe = document.createElement('div');
          gruppe.className = 'j-year';
          gruppe.innerHTML = '<h2>' + esc(jahr) + '</h2><ul></ul>';
          var vor = [].slice.call(toc.querySelectorAll('.j-year')).filter(function (g) { return g.querySelector('h2').textContent.trim() < jahr; })[0];
          toc.insertBefore(gruppe, vor || null);
        }
        var li = document.createElement('li');
        li.innerHTML = '<a href="#' + a.id + '"><span class="j-toc-t">' + esc(b.titel) + '</span><span class="j-toc-m">' + esc([b.rubrik || b.quelle, monat(b.datum)].filter(Boolean).join(' · ')) + '</span></a>';
        li.dataset.neu = '1';
        var ul = gruppe.querySelector('ul'), nach = [].slice.call(ul.children).filter(function (x) { return !x.dataset.neu; })[0];
        ul.insertBefore(li, nach || null);
      }
    });
    liste.insertBefore(frag, liste.firstChild);
    if (location.hash) {
      var ziel = document.getElementById(decodeURIComponent(location.hash.slice(1)));
      if (ziel) ziel.scrollIntoView();
    }
  }

  if (document.getElementById('vorschau') || document.querySelector('[data-v="auktion_datum"]')) laden('vorschau').then(vorschau).catch(function () {});
  if (document.querySelector('.hs-lots')) laden('ergebnisse').then(ergebnisse).catch(function () {});
  if (document.querySelector('[data-journal-karten]') || document.querySelector('main.j-list')) {
    laden('journal').then(function (d) { journalKarten(d); journalSeite(d); }).catch(function () {});
  }
})();
