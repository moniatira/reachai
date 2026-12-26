/* Shared marketing-site behavior: mobile nav + live demo widget. */
(function () {
  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  function closeNav(toggle, nav) {
    if (!toggle || !nav) return;
    nav.classList.remove('open');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.setAttribute('aria-label', 'Open menu');
  }

  function initNav() {
    var toggle = document.querySelector('.nav-toggle');
    var nav = document.getElementById('site-nav');
    if (!toggle || !nav) return;

    toggle.addEventListener('click', function () {
      var open = !nav.classList.contains('open');
      nav.classList.toggle('open', open);
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
      toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
    });

    nav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () { closeNav(toggle, nav); });
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') closeNav(toggle, nav);
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 900) closeNav(toggle, nav);
    });
  }

  function widgetBubble() {
    return document.querySelector('.rai-bubble');
  }

  function openWidget() {
    var bubble = widgetBubble();
    var panel = document.querySelector('.rai-panel');
    if (panel && panel.classList.contains('open')) {
      var input = panel.querySelector('.rai-input');
      if (input) input.focus();
      return true;
    }
    if (bubble) {
      bubble.click();
      return true;
    }
    return false;
  }

  function waitForWidget(cb, tries) {
    tries = tries || 0;
    if (widgetBubble()) {
      cb();
      return;
    }
    if (tries > 40) return;
    setTimeout(function () { waitForWidget(cb, tries + 1); }, 150);
  }

  function initDemoWidget() {
    if (document.body.getAttribute('data-page') !== 'demo') return;

    document.querySelectorAll('[data-open-widget]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        waitForWidget(openWidget);
      });
    });

    waitForWidget(function () {
      var chatPane = document.getElementById('demo-chat');
      // On small screens the widget is full-screen, so leave the prompt visible
      // until the visitor taps Open live chat.
      if (chatPane && chatPane.classList.contains('active') && window.innerWidth > 640) openWidget();
    });
  }

  ready(function () {
    initNav();
    initDemoWidget();
  });

  window.ReachAISite = { openWidget: openWidget, waitForWidget: waitForWidget };
})();
