/* Course IQ startup animation.
   A hole draws itself from tee to green, the ball flies and drops, the flag
   waves, then the club crest and the Course IQ wordmark come in. Behind it all:
   drifting topographic contour lines, or the club's aerial flyover video once
   Google has rendered it. Plays once per session; tap to skip; tap the crest in
   the header to replay. Reduced-motion users get a short fade. */
(function () {
  var css =
    '#cqSplash{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;flex-direction:column;overflow:hidden;cursor:pointer;color:#fff;' +
    'background:radial-gradient(120% 90% at 50% 40%,#2a6a49 0%,#163d29 45%,#0a1f14 100%);transition:opacity .7s ease,transform .7s ease,filter .7s ease}' +
    '#cqSplash.out{opacity:0;transform:scale(1.05);filter:blur(8px);pointer-events:none}' +
    '#cqSplash video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:0;transition:opacity 1.2s ease}' +
    '#cqSplash video.on{opacity:.55}' +
    '#cqSplash .cq-shade{position:absolute;inset:0;background:radial-gradient(90% 70% at 50% 45%,rgba(10,31,20,.25),rgba(10,31,20,.85))}' +
    '#cqSplash .cq-topo{position:absolute;inset:-10%;width:120%;height:120%;opacity:0;animation:cqFade 1.6s .1s ease forwards,cqDrift 18s linear infinite alternate}' +
    '#cqSplash .cq-topo path{fill:none;stroke:rgba(220,194,124,.16);stroke-width:1.2}' +
    '#cqSplash .cq-scene{position:relative;width:300px;height:210px;animation:cqSceneOut .7s 2.05s cubic-bezier(.6,0,.3,1) forwards}' +
    '#cqSplash .cq-fair{fill:none;stroke:#5FB37C;stroke-width:34;stroke-linecap:round;stroke-linejoin:round;opacity:.9;stroke-dasharray:420;stroke-dashoffset:420;animation:cqDraw .9s .15s cubic-bezier(.6,0,.2,1) forwards}' +
    '#cqSplash .cq-fair2{fill:none;stroke:#7DCB95;stroke-width:12;stroke-linecap:round;opacity:.55;stroke-dasharray:6 10;stroke-dashoffset:420;animation:cqDraw 1.1s .3s ease forwards}' +
    '#cqSplash .cq-green{fill:#8BE0A4;transform-origin:244px 52px;transform:scale(0);animation:cqPop .45s .8s cubic-bezier(.2,1.6,.4,1) forwards}' +
    '#cqSplash .cq-bunker{fill:#EAD9A6;transform:scale(0);animation:cqPop .4s 1s cubic-bezier(.2,1.6,.4,1) forwards}' +
    '#cqSplash .cq-tee{fill:#B9E5C6;opacity:0;animation:cqFade .3s .2s forwards}' +
    '#cqSplash .cq-pole{stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-dasharray:34;stroke-dashoffset:34;animation:cqDraw .35s 1.05s ease forwards}' +
    '#cqSplash .cq-flag{fill:#D9452F;transform-origin:246px 22px;transform:scaleX(0);animation:cqFlagIn .3s 1.35s ease forwards,cqWave .6s 1.65s ease-in-out infinite alternate}' +
    '#cqSplash .cq-ball{fill:#fff;opacity:0;animation:cqFade .05s .95s forwards}' +
    '#cqSplash .cq-shadow{fill:rgba(0,0,0,.35);opacity:0;animation:cqFade .05s .95s forwards}' +
    '#cqSplash .cq-sink{fill:none;stroke:#DCC27C;stroke-width:2;opacity:0;transform-origin:244px 54px;animation:cqSink .7s 1.9s ease-out forwards}' +
    '#cqSplash .cq-crestwrap{position:absolute;left:50%;top:50%;width:240px;height:240px;margin:-150px 0 0 -120px;display:flex;align-items:center;justify-content:center}' +
    '#cqSplash .cq-ring{position:absolute;inset:0;width:100%;height:100%}' +
    '#cqSplash .cq-ring circle{fill:none;stroke-linecap:round}' +
    '#cqSplash .cq-r1{stroke:#DCC27C;stroke-width:1.6;stroke-dasharray:691;stroke-dashoffset:691;animation:cqDraw 1s 2.2s cubic-bezier(.6,0,.2,1) forwards}' +
    '#cqSplash .cq-r2{stroke:#B8963E;stroke-width:1;stroke-dasharray:3 8;opacity:0;transform-origin:120px 120px;animation:cqFade .6s 2.5s forwards,cqSpin 16s linear infinite}' +
    '#cqSplash .cq-glow{position:absolute;width:210px;height:210px;border-radius:50%;background:radial-gradient(circle,rgba(220,194,124,.42),rgba(220,194,124,0) 65%);opacity:0;animation:cqGlow 2s 2.35s ease-in-out forwards}' +
    '#cqSplash .cq-crest{position:relative;height:160px;aspect-ratio:240/382;opacity:0;transform:translateY(16px) scale(.6);filter:blur(10px);animation:cqCrest 1s 2.3s cubic-bezier(.2,1.3,.35,1) forwards}' +
    '#cqSplash .cq-crest img{display:block;width:100%;height:100%;filter:drop-shadow(0 10px 18px rgba(0,0,0,.5))}' +
    '#cqSplash .cq-shine{position:absolute;inset:0;-webkit-mask:url(/crest.png) center/contain no-repeat;mask:url(/crest.png) center/contain no-repeat;background:linear-gradient(105deg,transparent 38%,rgba(255,255,255,.85) 50%,transparent 62%) no-repeat;background-size:260% 100%;background-position:130% 0;animation:cqShine 1s 3.1s ease-in-out forwards}' +
    '#cqSplash .cq-text{position:absolute;left:0;right:0;top:50%;margin-top:112px;text-align:center}' +
    '#cqSplash .cq-word{font-family:"Libre Caslon Text",Georgia,serif;font-size:40px;line-height:1;white-space:nowrap}' +
    '#cqSplash .cq-word span{display:inline-block;opacity:0;transform:translateY(14px);animation:cqUp .55s cubic-bezier(.2,.9,.3,1) forwards}' +
    '#cqSplash .cq-word em{font-style:italic;color:#DCC27C;font-weight:700}' +
    '#cqSplash .cq-rule{height:1.5px;width:0;margin:16px auto 12px;background:linear-gradient(90deg,transparent,#DCC27C,transparent);animation:cqRule .8s 3.4s ease forwards}' +
    '#cqSplash .cq-sub{font:700 11.5px Figtree,system-ui,sans-serif;color:#A9C9B4;text-transform:uppercase;letter-spacing:.7em;opacity:0;animation:cqSub .9s 3.5s ease forwards;padding:0 16px}' +
    '#cqSplash .cq-skip{position:absolute;bottom:calc(22px + env(safe-area-inset-bottom,0px));left:0;right:0;text-align:center;font:600 12px Figtree,system-ui,sans-serif;color:#7FA58C;opacity:0;animation:cqFade .6s 1.2s forwards}' +
    '#cqSplash .cq-credit{position:absolute;bottom:calc(6px + env(safe-area-inset-bottom,0px));right:10px;font:600 10px Figtree,system-ui,sans-serif;color:rgba(255,255,255,.55)}' +
    '@keyframes cqDraw{to{stroke-dashoffset:0}}@keyframes cqFade{to{opacity:1}}@keyframes cqPop{to{transform:scale(1)}}' +
    '@keyframes cqFlagIn{to{transform:scaleX(1)}}@keyframes cqWave{from{transform:scaleX(1) skewY(0)}to{transform:scaleX(.82) skewY(-7deg)}}' +
    '@keyframes cqSink{0%{opacity:.9;transform:scale(.2)}100%{opacity:0;transform:scale(3.2)}}' +
    '@keyframes cqSceneOut{to{opacity:0;transform:translateY(-40px) scale(.7);filter:blur(4px)}}' +
    '@keyframes cqDrift{to{transform:translate(-4%,-3%) rotate(4deg)}}@keyframes cqSpin{to{transform:rotate(360deg)}}' +
    '@keyframes cqGlow{0%{opacity:0;transform:scale(.6)}45%{opacity:1;transform:scale(1.08)}100%{opacity:.55;transform:scale(1)}}' +
    '@keyframes cqCrest{60%{filter:blur(0)}to{opacity:1;transform:none;filter:blur(0)}}@keyframes cqShine{to{background-position:-30% 0}}' +
    '@keyframes cqUp{to{opacity:1;transform:none}}@keyframes cqRule{to{width:220px}}@keyframes cqSub{to{opacity:1;letter-spacing:.26em}}' +
    '@media(prefers-reduced-motion:reduce){#cqSplash *{animation-duration:.01s!important;animation-delay:0s!important}}';

  // Wobbly closed contour lines, like a topo map of rolling ground.
  function topo() {
    var p = '', cx = 600, cy = 500;
    for (var k = 0; k < 14; k++) {
      var r = 60 + k * 42, d = '';
      for (var i = 0; i <= 72; i++) {
        var a = i / 72 * Math.PI * 2;
        var rr = r * (1 + .13 * Math.sin(a * 3 + k * .7) + .07 * Math.sin(a * 5 - k));
        d += (i ? 'L' : 'M') + (cx + rr * Math.cos(a) * 1.25).toFixed(1) + ' ' + (cy + rr * Math.sin(a)).toFixed(1);
      }
      p += '<path d="' + d + 'Z"/>';
    }
    return '<svg class="cq-topo" viewBox="0 0 1200 1000" preserveAspectRatio="xMidYMid slice">' + p + '</svg>';
  }

  function build() {
    if (!document.getElementById('cqSplashCss')) { var st = document.createElement('style'); st.id = 'cqSplashCss'; st.textContent = css; document.head.appendChild(st); }
    var hole = 'M48 182 C 80 150, 110 150, 140 128 S 200 70, 244 54';
    var flight = 'M48 182 Q 150 -40 244 54';
    var word = 'Course'.split('').map(function (c, i) { return '<span style="animation-delay:' + (2.75 + i * .05).toFixed(2) + 's">' + c + '</span>'; }).join('') +
      '<span style="animation-delay:3.05s">&nbsp;</span><span style="animation-delay:3.1s"><em>IQ</em></span>';
    var d = document.createElement('div'); d.id = 'cqSplash'; d.setAttribute('aria-hidden', 'true');
    d.innerHTML = '<video muted playsinline loop preload="auto"></video><div class="cq-shade"></div>' + topo() +
      '<svg class="cq-scene" viewBox="0 0 300 210">' +
        '<path class="cq-fair" d="' + hole + '"/><path class="cq-fair2" d="' + hole + '"/>' +
        '<rect class="cq-tee" x="36" y="176" width="24" height="12" rx="4"/>' +
        '<ellipse class="cq-bunker" cx="214" cy="80" rx="12" ry="7" style="transform-origin:214px 80px"/><ellipse class="cq-bunker" cx="268" cy="40" rx="9" ry="6" style="transform-origin:268px 40px"/>' +
        '<ellipse class="cq-green" cx="244" cy="52" rx="30" ry="20"/>' +
        '<line class="cq-pole" x1="246" y1="54" x2="246" y2="20"/><path class="cq-flag" d="M246 21 L268 27 L246 33 Z"/>' +
        '<ellipse class="cq-shadow" rx="5" ry="2.2"><animateMotion dur=".95s" begin=".95s" fill="freeze" path="' + hole + '" keyPoints="0;1" keyTimes="0;1" calcMode="spline" keySplines=".3 0 .4 1"/></ellipse>' +
        '<circle class="cq-ball" r="4.2"><animateMotion dur=".95s" begin=".95s" fill="freeze" path="' + flight + '" calcMode="spline" keyTimes="0;1" keyPoints="0;1" keySplines=".3 0 .4 1"/>' +
          '<animate attributeName="r" begin="1.9s" dur=".25s" from="4.2" to="0" fill="freeze"/></circle>' +
        '<circle class="cq-sink" cx="244" cy="54" r="8"/>' +
      '</svg>' +
      '<div class="cq-crestwrap"><div class="cq-glow"></div><svg class="cq-ring" viewBox="0 0 240 240"><circle class="cq-r1" cx="120" cy="120" r="110" transform="rotate(-90 120 120)"/><circle class="cq-r2" cx="120" cy="120" r="98"/></svg>' +
      '<div class="cq-crest"><img src="/crest.png" alt=""><div class="cq-shine"></div></div></div>' +
      '<div class="cq-text"><div class="cq-word">' + word + '</div><div class="cq-rule"></div><div class="cq-sub">Country Club of Little Rock · Golf Course</div></div>' +
      '<div class="cq-skip">Tap to continue</div><div class="cq-credit"></div>';
    return d;
  }

  // Use the club's aerial flyover video as the backdrop once Google has made it.
  function backdrop(d) {
    fetch('/api/public/flyover').then(function (r) { return r.json(); }).then(function (j) {
      if (!j.url) return;
      var v = d.querySelector('video');
      v.src = j.url;
      v.addEventListener('canplay', function () { v.classList.add('on'); v.play().catch(function () {}); }, { once: true });
      d.querySelector('.cq-credit').textContent = j.credit || 'Imagery © Google';
    }).catch(function () {});
  }

  function play(force) {
    var seen = false; try { seen = sessionStorage.getItem('cq_splash') === '1'; } catch (e) {}
    if (seen && !force) return;
    try { sessionStorage.setItem('cq_splash', '1'); } catch (e) {}
    var old = document.getElementById('cqSplash'); if (old) old.remove();
    var d = build(), done = false, reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    function end() { if (done) return; done = true; d.classList.add('out'); setTimeout(function () { d.remove(); }, 750); }
    d.addEventListener('click', end);
    (document.body || document.documentElement).appendChild(d);
    backdrop(d);
    setTimeout(end, reduce ? 700 : 4900);
  }
  window.cqSplash = play;
  if (!/[#&]pass=/.test(location.hash)) play(false); // opened inside Clubhouse IQ: its own intro just played
})();
