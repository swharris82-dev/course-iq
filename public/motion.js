/* Course IQ motion. Screens glide in, cards rise in sequence, numbers count up,
   bars fill, charts draw themselves, buttons press. Loading shows a shimmer.
   Decoration only: nothing here changes data. Honors reduced motion. */
(function () {
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var st = document.createElement('style');
  st.textContent =
    'main.enter > *{animation:mvIn .42s cubic-bezier(.2,.9,.3,1) both}' +
    'main.enter > *:nth-child(2){animation-delay:.04s}main.enter > *:nth-child(3){animation-delay:.08s}main.enter > *:nth-child(4){animation-delay:.12s}' +
    'main.enter > *:nth-child(5){animation-delay:.16s}main.enter > *:nth-child(6){animation-delay:.2s}main.enter > *:nth-child(n+7){animation-delay:.24s}' +
    '.kpis .kpi{animation:mvRise .5s cubic-bezier(.2,.9,.3,1) both}.kpis .kpi:nth-child(2){animation-delay:.06s}.kpis .kpi:nth-child(3){animation-delay:.12s}.kpis .kpi:nth-child(4){animation-delay:.18s}' +
    '.kpi.bad{position:relative}.kpi.bad::after{content:"";position:absolute;top:12px;right:12px;width:8px;height:8px;border-radius:50%;background:var(--rose);animation:mvPing 1.6s ease-out infinite}' +
    '.bar i{animation:mvFill .9s cubic-bezier(.2,.9,.25,1) both;transform-origin:left}' +
    'svg.spark path{stroke-dasharray:3000;stroke-dashoffset:3000;animation:mvDraw 1.4s .1s cubic-bezier(.4,0,.2,1) forwards}' +
    'svg.spark path[stroke-dasharray]{animation:none;stroke-dashoffset:0}' +
    '.btn,.kpi.tap,.card.tap,.list .item,nav.tabs button,.mside button,.mchips button{transition:transform .12s ease,box-shadow .2s ease,background .2s}' +
    '.btn:active,.kpi.tap:active,.card.tap:active,.list .item:active,nav.tabs button:active,.mside button:active{transform:scale(.96)}' +
    '.card.tap:hover,.kpi.tap:hover{box-shadow:0 2px 4px rgba(20,56,38,.06),0 14px 30px -14px rgba(20,56,38,.35)}' +
    'nav.tabs button.on svg{animation:mvPop .35s cubic-bezier(.2,1.6,.4,1)}' +
    'nav.tabs button{position:relative}nav.tabs button.on::before{content:"";position:absolute;top:-6px;left:30%;right:30%;height:3px;border-radius:0 0 3px 3px;background:var(--brass);animation:mvBar .35s ease}' +
    '.sheet{animation:mvSheet .32s cubic-bezier(.2,.9,.3,1)}' +
    '.skel{background:linear-gradient(90deg,#E4EBE2 0%,#F3F7F1 50%,#E4EBE2 100%);background-size:200% 100%;animation:mvShim 1.2s linear infinite;border-radius:14px}' +
    '.toast{animation:mvToast .35s cubic-bezier(.2,1.4,.4,1)}' +
    '.live-dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:#2BB673;box-shadow:0 0 0 0 rgba(43,182,115,.6);animation:mvLive 1.8s infinite}' +
    '@keyframes mvIn{from{opacity:0;transform:translateY(14px)}}@keyframes mvRise{from{opacity:0;transform:translateY(10px) scale(.98)}}' +
    '@keyframes mvFill{from{transform:scaleX(0)}}@keyframes mvDraw{to{stroke-dashoffset:0}}@keyframes mvPop{50%{transform:scale(1.25)}}' +
    '@keyframes mvBar{from{left:50%;right:50%}}@keyframes mvSheet{from{transform:translateY(40px);opacity:.3}}' +
    '@keyframes mvShim{to{background-position:-200% 0}}@keyframes mvToast{from{transform:translate(-50%,20px);opacity:0}}' +
    '@keyframes mvPing{0%{box-shadow:0 0 0 0 rgba(184,50,42,.5)}100%{box-shadow:0 0 0 9px rgba(184,50,42,0)}}' +
    '@keyframes mvLive{70%{box-shadow:0 0 0 8px rgba(43,182,115,0)}100%{box-shadow:0 0 0 0 rgba(43,182,115,0)}}' +
    '@media(prefers-reduced-motion:reduce){main.enter > *,.kpis .kpi,.bar i,svg.spark path,.sheet,.toast,nav.tabs button.on svg{animation:none!important;stroke-dashoffset:0!important}}';
  document.head.appendChild(st);

  // Count numbers up from zero, keeping $ , % and units around them.
  function countUp(el) {
    if (reduce || el.dataset.cu) return; el.dataset.cu = '1';
    var txt = el.textContent, m = txt.match(/-?[\d,]+(\.\d+)?/); if (!m) return;
    var raw = m[0], target = parseFloat(raw.replace(/,/g, '')); if (!isFinite(target) || target === 0) return;
    var dec = (raw.split('.')[1] || '').length, comma = raw.indexOf(',') >= 0, pre = txt.slice(0, m.index), post = txt.slice(m.index + raw.length);
    var t0 = performance.now(), D = Math.min(1100, 450 + Math.log10(Math.abs(target) + 1) * 180);
    var fmt = function (v) { var s = v.toFixed(dec); if (comma) { var p = s.split('.'); p[0] = Number(p[0]).toLocaleString('en-US'); s = p.join('.'); } return s; };
    (function f(now) { var k = Math.min(1, (now - t0) / D), e = 1 - Math.pow(1 - k, 3); el.textContent = pre + fmt(target * e) + post; if (k < 1) requestAnimationFrame(f); else el.textContent = txt; })(t0);
  }
  var SEL = '.kpi b,.hero .big,.mpanel .kpi b';
  function scan(root) { if (root.querySelectorAll) root.querySelectorAll(SEL).forEach(countUp); }
  new MutationObserver(function (ms) {
    ms.forEach(function (m) { m.addedNodes.forEach(function (n) { if (n.nodeType === 1) { if (n.matches && n.matches(SEL)) countUp(n); scan(n); } }); });
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Each new screen glides in.
  window.addEventListener('hashchange', function () {
    var m = document.querySelector('main'); if (!m || document.body.classList.contains('mapmode')) return;
    m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter');
  });

  // Shimmer placeholder while a screen loads.
  window.CQskeleton = function () {
    return '<div class="skel" style="height:34px;width:55%;margin:6px 2px 16px"></div><div class="kpis">' + '<div class="skel" style="height:78px"></div>'.repeat(4) + '</div>' +
      '<div class="skel" style="height:170px;margin-bottom:12px"></div><div class="skel" style="height:120px"></div>';
  };
})();
