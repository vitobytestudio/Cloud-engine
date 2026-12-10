(function () {
  var content = document.getElementById('content');
  var body = document.body;
  var startupTimer = window.setTimeout(showLoadError, 20000);

  function showLoadError() {
    if (!content || body.getAttribute('data-app-started') === 'true') return;
    body.classList.add('locked');
    var card = document.createElement('section');
    card.className = 'login-card';
    var mark = document.createElement('div');
    mark.className = 'brand-mark';
    mark.textContent = 'م';
    var heading = document.createElement('h1');
    heading.textContent = 'تعذّر تشغيل المتجر';
    var message = document.createElement('p');
    message.textContent = 'لم تكتمل ملفات الواجهة. تحقّق من الاتصال ثم أعد المحاولة.';
    var retry = document.createElement('button');
    retry.className = 'primary-btn';
    retry.type = 'button';
    retry.textContent = 'إعادة المحاولة';
    retry.addEventListener('click', function () { window.location.reload(); });
    card.appendChild(mark);
    card.appendChild(heading);
    card.appendChild(message);
    card.appendChild(retry);
    while (content.firstChild) content.removeChild(content.firstChild);
    content.appendChild(card);
  }

  function loadApp(source) {
    var script = document.createElement('script');
    script.src = source;
    script.onerror = showLoadError;
    document.head.appendChild(script);
  }

  function loadLegacy() {
    loadApp('/app.legacy.js');
  }

  var supportsModules = 'noModule' in document.createElement('script');
  if (!supportsModules) {
    loadLegacy();
    return;
  }

  var probe = document.createElement('script');
  probe.type = 'module';
  probe.src = '/modern-browser-check.js';
  probe.onload = function () {
    loadApp('/app.js');
  };
  probe.onerror = loadLegacy;
  document.head.appendChild(probe);
})();
