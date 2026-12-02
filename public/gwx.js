/* Live conditions from Google: current weather, a 24-hour forecast with an
   hour-by-hour spray window, air quality and pollen for crew safety, and
   animated weather icons. Calls go straight from the browser to Google with the
   club's key, which Google only accepts from this site. */
(function (C) {
  var esc = C.esc;
  var cache = null, at = 0, pending = null;

  function get(url) { return fetch(url).then(function (r) { return r.json(); }); }
  C.gwx = function (force) {
    if (cache && !force && Date.now() - at < 10 * 60000) return Promise.resolve(cache);
    if (pending) return pending;
    pending = C.api('/api/google').then(function (g) {
      if (!g.key) return null;
      var loc = 'location.latitude=' + g.lat + '&location.longitude=' + g.lng, k = 'key=' + encodeURIComponent(g.key);
      var lang = LANG === 'es' ? '&languageCode=es' : '';
      return Promise.all([
        get('https://weather.googleapis.com/v1/currentConditions:lookup?' + k + '&' + loc + '&unitsSystem=IMPERIAL' + lang).catch(function () { return null; }),
        get('https://weather.googleapis.com/v1/forecast/hours:lookup?' + k + '&' + loc + '&unitsSystem=IMPERIAL&hours=24&pageSize=24' + lang).catch(function () { return null; }),
        fetch('https://airquality.googleapis.com/v1/currentConditions:lookup?' + k, { method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ location: { latitude: g.lat, longitude: g.lng }, extraComputations: ['HEALTH_RECOMMENDATIONS'], languageCode: LANG === 'es' ? 'es' : 'en' }) }).then(function (r) { return r.json(); }).catch(function () { return null; }),
        get('https://pollen.googleapis.com/v1/forecast:lookup?' + k + '&' + loc + '&days=1&plantsDescription=false' + lang).catch(function () { return null; })
      ]).then(function (r) {
        cache = { now: r[0] && !r[0].error ? r[0] : null, hours: r[1] && r[1].forecastHours || [], air: r[2] && r[2].indexes ? r[2] : null, pollen: r[3] && r[3].dailyInfo ? r[3].dailyInfo[0] : null };
        at = Date.now(); return cache;
      });
    }).finally(function () { pending = null; });
    return pending;
  };

  // Spray rating for one hour: drift, wash-off and heat.
  C.sprayHour = function (h) {
    var wind = (h.wind && h.wind.speed && h.wind.speed.value) || 0, gust = (h.wind && h.wind.gust && h.wind.gust.value) || 0;
    var rain = (h.precipitation && h.precipitation.probability && h.precipitation.probability.percent) || 0, t = h.temperature ? h.temperature.degrees : 70;
    var why = [];
    if (wind > 10 || gust > 15) why.push('wind ' + Math.round(wind) + (gust > wind + 3 ? '–' + Math.round(gust) : '') + ' mph');
    if (rain >= 40) why.push(rain + '% rain');
    if (t >= 88) why.push('heat'); if (t <= 40) why.push('cold');
    if (wind < 2 && !h.isDaytime) why.push('inversion risk');
    var rating = !why.length ? 'good' : (why.length === 1 && (wind <= 13 && rain < 60) ? 'fair' : 'poor');
    return { rating: rating, why: why, wind: wind, rain: rain, t: t };
  };

  /* ---------- animated icons ---------- */
  var ST = '<style>.wxi{overflow:visible}.wxi .sun-r{transform-origin:32px 32px;animation:wxSpin 14s linear infinite}.wxi .cl{animation:wxDrift 5s ease-in-out infinite alternate}' +
    '.wxi .cl2{animation:wxDrift 6.5s ease-in-out infinite alternate-reverse}.wxi .drop{animation:wxDrop 1.1s linear infinite}.wxi .drop:nth-of-type(2){animation-delay:.35s}.wxi .drop:nth-of-type(3){animation-delay:.7s}' +
    '.wxi .bolt{animation:wxBolt 2.4s steps(1) infinite}.wxi .flake{animation:wxSnow 2.6s linear infinite}.wxi .flake:nth-of-type(2){animation-delay:.9s}.wxi .flake:nth-of-type(3){animation-delay:1.7s}' +
    '.wxi .fog{animation:wxDrift 3.5s ease-in-out infinite alternate}.wxi .moon{animation:wxGlow 4s ease-in-out infinite alternate}' +
    '@keyframes wxSpin{to{transform:rotate(360deg)}}@keyframes wxDrift{to{transform:translateX(4px)}}@keyframes wxDrop{0%{transform:translateY(-4px);opacity:0}30%{opacity:1}100%{transform:translateY(12px);opacity:0}}' +
    '@keyframes wxBolt{0%,86%,100%{opacity:0}88%,94%{opacity:1}}@keyframes wxSnow{0%{transform:translate(0,-4px);opacity:0}30%{opacity:1}100%{transform:translate(3px,12px);opacity:0}}@keyframes wxGlow{to{filter:drop-shadow(0 0 6px rgba(255,236,160,.8))}}' +
    '@media(prefers-reduced-motion:reduce){.wxi *{animation:none!important}}</style>';
  document.head.insertAdjacentHTML('beforeend', ST);
  var sun = '<g class="sun-r" stroke="#F5B83D" stroke-width="3" stroke-linecap="round">' + [0, 45, 90, 135, 180, 225, 270, 315].map(function (a) { var r = a * Math.PI / 180; return '<line x1="' + (32 + 17 * Math.cos(r)).toFixed(1) + '" y1="' + (32 + 17 * Math.sin(r)).toFixed(1) + '" x2="' + (32 + 23 * Math.cos(r)).toFixed(1) + '" y2="' + (32 + 23 * Math.sin(r)).toFixed(1) + '"/>'; }).join('') + '</g><circle cx="32" cy="32" r="11" fill="#F7C548"/>';
  var moon = '<path class="moon" d="M38 14a18 18 0 1 0 12 30A15 15 0 0 1 38 14z" fill="#F4E3A1"/>';
  var cloud = function (cls, dx, dy, col) { return '<g class="' + cls + '" transform="translate(' + dx + ' ' + dy + ')"><path d="M18 46h30a10 10 0 0 0 0-20 14 14 0 0 0-27-3A10 10 0 0 0 18 46z" fill="' + (col || '#E8EEF2') + '"/></g>'; };
  C.wxIcon = function (type, day, size) {
    type = String(type || 'CLEAR'); size = size || 44;
    var g = '';
    var sky = day === false ? moon : sun;
    if (/THUNDER/.test(type)) g = cloud('cl', 0, -2, '#B9C3CC') + '<path class="bolt" d="M33 44l-6 10h6l-3 9 9-13h-6l4-6z" fill="#F5C542"/>';
    else if (/SNOW|FLURR|SLEET|ICE|HAIL/.test(type)) g = cloud('cl', 0, -4, '#DDE5EA') + '<g fill="#fff" stroke="#9FB4C4" stroke-width=".6"><circle class="flake" cx="24" cy="50" r="2.4"/><circle class="flake" cx="33" cy="50" r="2.4"/><circle class="flake" cx="42" cy="50" r="2.4"/></g>';
    else if (/RAIN|SHOWER|DRIZZLE/.test(type)) g = (/SCATTERED|CHANCE|LIGHT/.test(type) ? '<g transform="translate(10 -8) scale(.7)">' + sky + '</g>' : '') + cloud('cl', 0, -4, '#C9D3DB') + '<g stroke="#3A8FCB" stroke-width="2.6" stroke-linecap="round"><line class="drop" x1="24" y1="48" x2="22" y2="54"/><line class="drop" x1="33" y1="48" x2="31" y2="54"/><line class="drop" x1="42" y1="48" x2="40" y2="54"/></g>';
    else if (/FOG|HAZE|MIST|SMOKE/.test(type)) g = '<g stroke="#B9C6CF" stroke-width="3.2" stroke-linecap="round"><line class="fog" x1="12" y1="28" x2="50" y2="28"/><line class="fog" x1="16" y1="36" x2="54" y2="36" style="animation-delay:.6s"/><line class="fog" x1="10" y1="44" x2="46" y2="44" style="animation-delay:1.2s"/></g>';
    else if (/WIND/.test(type)) g = '<g fill="none" stroke="#9FB4C4" stroke-width="3" stroke-linecap="round"><path class="fog" d="M8 26h30a6 6 0 1 0-6-6"/><path class="fog" d="M8 36h40a6 6 0 1 1-6 6" style="animation-delay:.5s"/></g>';
    else if (/MOSTLY_CLOUDY|^CLOUDY|OVERCAST/.test(type)) g = cloud('cl2', -6, -10, '#CDD6DD') + cloud('cl', 4, -2);
    else if (/PARTLY|MOSTLY_CLEAR/.test(type)) g = '<g transform="translate(-6 -8)">' + sky + '</g>' + cloud('cl', 4, 2);
    else g = sky;
    return '<svg class="wxi" width="' + size + '" height="' + size + '" viewBox="0 0 64 64">' + g + '</svg>';
  };
  // Open-Meteo daily data has no condition code; guess one for the icon.
  C.wxGuess = function (d) { return (d.rain_in || 0) >= 0.3 ? 'RAIN' : (d.rain_in || 0) >= 0.05 ? 'LIGHT_RAIN' : (d.rh_mean || 0) >= 85 ? 'MOSTLY_CLOUDY' : (d.rh_mean || 0) >= 72 ? 'PARTLY_CLOUDY' : 'CLEAR'; };

  /* ---------- panels ---------- */
  C.hourStrip = function (hours) {
    if (!hours || !hours.length) return '';
    return '<div class="hrs">' + hours.map(function (h) {
      var s = C.sprayHour(h), d = new Date(h.interval.startTime);
      return '<div class="hr ' + s.rating + '" title="' + esc(s.why.join(', ') || 'good spray conditions') + '"><div class="tiny">' + d.toLocaleTimeString('en-US', { hour: 'numeric' }) + '</div>' + C.wxIcon(h.weatherCondition && h.weatherCondition.type, h.isDaytime, 30) +
        '<b>' + Math.round(s.t) + '°</b><div class="tiny">' + Math.round(s.wind) + ' mph</div><div class="tiny">' + (s.rain ? '💧' + s.rain + '%' : '&nbsp;') + '</div><i></i></div>';
    }).join('') + '</div><div class="row tiny muted" style="margin-top:6px"><span class="dot" style="background:#2BB673"></span> spray <span class="dot" style="background:#E3B341"></span> marginal <span class="dot" style="background:#D9452F"></span> hold · wind, gusts, rain chance, heat and calm-night inversions</div>';
  };

  C.safetyCard = function (w) {
    if (!w || (!w.now && !w.air && !w.pollen)) return '';
    var n = w.now || {}, tiles = [];
    if (n.heatIndex || n.feelsLikeTemperature) {
      var hi = Math.round((n.heatIndex || n.feelsLikeTemperature).degrees);
      tiles.push(['Heat index', hi + '°', hi >= 103 ? 'r' : hi >= 90 ? 'a' : 'g', hi >= 103 ? 'Danger: rest breaks every hour' : hi >= 90 ? 'Water, shade and breaks' : 'Normal']);
    }
    if (n.uvIndex != null) tiles.push(['UV', String(n.uvIndex), n.uvIndex >= 8 ? 'r' : n.uvIndex >= 6 ? 'a' : 'g', n.uvIndex >= 6 ? 'Sunscreen and hats' : 'Low']);
    if (w.air && w.air.indexes && w.air.indexes[0]) { var a = w.air.indexes[0]; tiles.push(['Air quality', String(a.aqi), a.aqi < 40 ? 'r' : a.aqi < 60 ? 'a' : 'g', a.category]); }
    if (w.pollen && w.pollen.pollenTypeInfo) w.pollen.pollenTypeInfo.forEach(function (p) {
      if (!p.indexInfo) return; var v = p.indexInfo.value;
      tiles.push([p.displayName + ' pollen', p.indexInfo.category, v >= 4 ? 'r' : v >= 3 ? 'a' : 'g', 'Index ' + v + ' of 5']);
    });
    if (!tiles.length) return '';
    return '<div class="card"><div class="row"><h3 class="grow">Crew safety</h3><span class="tiny muted"><span class="live-dot"></span> Google</span></div><div class="safety">' + tiles.map(function (x) {
      return '<div class="sf ' + x[2] + '"><span>' + esc(x[0]) + '</span><b>' + esc(x[1]) + '</b><small>' + esc(x[3]) + '</small></div>';
    }).join('') + '</div>' + (w.air && w.air.healthRecommendations && w.air.healthRecommendations.generalPopulation ? '<p class="tiny muted" style="margin:8px 0 0">' + esc(w.air.healthRecommendations.generalPopulation) + '</p>' : '') + '</div>';
  };
})(CIQ);
