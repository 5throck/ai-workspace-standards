/**
 * sidebar-toggle.js — mobile off-canvas drawer for the handbook sidebar.
 *
 * HTML contract (sidebar pages only; index pages without a sidebar omit it):
 *   <head> … <link href="assets/css/handbook-components.css">
 *            <script src="assets/sidebar-toggle.js"></script>   (no defer, depth-relative src)
 *   <div class="layout"><nav>…</nav><main><article class="reading">…</article></main></div>
 *
 * Behaviour:
 * - Synchronous phase (runs in <head>): adds the `sidebar-js` marker class to
 *   <html> before first paint so phones never flash the no-JS stacked nav.
 *   Pages that lack this script keep the CSS no-JS fallback (stacked nav).
 * - After DOMContentLoaded: injects a ☰ toggle button (first child of <body>)
 *   and a backdrop, then wires open/close. State classes: `sidebar-open` on <html>.
 * - At <=900px the CSS turns `.layout > nav` into a drawer; at >=901px the
 *   sidebar is always visible and the toggle is hidden by CSS.
 * - No dependencies, no inline styles (CSP: script-src 'self'). Styles live in
 *   handbook-components.css (section V, SIDEBAR-DRAWER v1).
 */
(function () {
  'use strict';

  var root = document.documentElement;
  if (!root.classList || !window.matchMedia) return;
  root.classList.add('sidebar-js');

  var LABELS = {
    en: { open: 'Open navigation', close: 'Close navigation', contents: 'Contents' },
    ko: { open: '탐색 메뉴 열기', close: '탐색 메뉴 닫기', contents: '목차' },
    ja: { open: 'ナビゲーションを開く', close: 'ナビゲーションを閉じる', contents: '目次' },
    es: { open: 'Abrir navegación', close: 'Cerrar navegación', contents: 'Índice' }
  };
  var lang = (root.lang || 'en').split('-')[0];
  var L = LABELS[lang] || LABELS.en;

  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

  function init() {
    var layout = document.querySelector('.layout');
    var nav = document.querySelector('.layout > nav');
    var main = document.querySelector('.layout > main');
    if (!layout || !nav || !main) {
      root.classList.remove('sidebar-js');
      return;
    }

    if (!nav.id) nav.id = 'site-nav';
    if (!nav.getAttribute('aria-label')) nav.setAttribute('aria-label', L.contents);

    var toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'sidebar-toggle';
    toggle.setAttribute('aria-controls', nav.id);
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', L.open);
    var icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '☰';
    toggle.appendChild(icon);
    document.body.insertBefore(toggle, document.body.firstChild);

    var backdrop = document.createElement('div');
    backdrop.className = 'sidebar-backdrop';
    backdrop.hidden = true;
    layout.parentNode.insertBefore(backdrop, layout.nextSibling);

    var isOpen = false;
    var usedInert = false;
    var mq = window.matchMedia('(max-width: 900px)');

    function focusables() {
      var all = nav.querySelectorAll(FOCUSABLE);
      var out = [];
      for (var i = 0; i < all.length; i++) {
        if (all[i].offsetWidth || all[i].offsetHeight || all[i].getClientRects().length) out.push(all[i]);
      }
      return out;
    }

    function open() {
      if (isOpen) return;
      isOpen = true;
      root.classList.add('sidebar-open');
      toggle.setAttribute('aria-expanded', 'true');
      toggle.setAttribute('aria-label', L.close);
      icon.textContent = '✕';
      backdrop.hidden = false;
      if ('inert' in main) {
        main.inert = true;
        usedInert = true;
      } else {
        main.setAttribute('aria-hidden', 'true');
        usedInert = false;
      }
      var target = nav.querySelector('a.active') || focusables()[0];
      if (target) target.focus();
    }

    function close(returnFocus) {
      if (!isOpen) return;
      isOpen = false;
      root.classList.remove('sidebar-open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', L.open);
      icon.textContent = '☰';
      backdrop.hidden = true;
      if (usedInert) main.inert = false;
      else main.removeAttribute('aria-hidden');
      if (returnFocus) toggle.focus();
    }

    toggle.addEventListener('click', function () {
      if (isOpen) close(true);
      else open();
    });
    backdrop.addEventListener('click', function () { close(true); });

    document.addEventListener('keydown', function (e) {
      if (!isOpen) return;
      if (e.key === 'Escape' || e.key === 'Esc') {
        close(true);
        return;
      }
      if (e.key !== 'Tab') return;
      var list = focusables();
      if (!list.length) return;
      var last = list[list.length - 1];
      if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        toggle.focus();
      } else if (e.shiftKey && document.activeElement === toggle) {
        e.preventDefault();
        last.focus();
      }
    });

    // Delegated handlers on the nav so they run after inpage-search.js has handled its own keydown.
    nav.addEventListener('keydown', function (e) {
      if (e.key !== 'Enter') return;
      var t = e.target;
      var box = t && t.parentNode ? t.parentNode.parentNode : null;
      if (t && t.tagName === 'INPUT' && box && box.classList && box.classList.contains('ip-search')) {
        close(true);
      }
    });

    nav.addEventListener('click', function (e) {
      var a = e.target;
      while (a && a !== nav && a.tagName !== 'A') a = a.parentNode;
      if (!a || a === nav || !a.getAttribute('href')) return;
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
      if (a.target && a.target !== '_self') return;
      var sameHash = a.hash && a.pathname === window.location.pathname;
      close(false);
      if (sameHash) {
        // No preventDefault: the browser performs the fragment navigation after the scroll lock is released.
        window.requestAnimationFrame(function () {
          var el = null;
          try { el = document.getElementById(decodeURIComponent(a.hash.slice(1))); } catch (err) { el = null; }
          if (!el) return;
          if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
          el.focus({ preventScroll: true });
        });
      }
    });

    function onMq() { if (!mq.matches) close(false); }
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);

    window.addEventListener('pageshow', function (e) {
      if (e.persisted) close(false);
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
