/* 3D course view: Google Photorealistic 3D Tiles in CesiumJS. Hole flyovers,
   a full course tour, orbiting a green, and the traced surfaces draped on top.
   Turns on once a Google Maps Platform key is saved in Settings. */
(function (C) {
  var esc = C.esc, $ = C.$, $$ = C.$$;
  var CESIUM = 'https://cdn.jsdelivr.net/npm/cesium@1.148.0/Build/Cesium/';
  var KIND_COL = { greens: '#2BB673', tees: '#7DCB4B', fairways: '#4E9F3D', bunkers: '#F2E2A8', practice: '#36A0A8', other: '#4A90D9', rough: '#8C9B3A' };

  function loadCesium(cb) {
    if (window.Cesium) return cb();
    window.CESIUM_BASE_URL = CESIUM;
    var l = document.createElement('link'); l.rel = 'stylesheet'; l.href = CESIUM + 'Widgets/widgets.css'; document.head.appendChild(l);
    var s = document.createElement('script'); s.src = CESIUM + 'Cesium.js'; s.onload = cb;
    s.onerror = function () { C.toast('Could not load the 3D engine', true); }; document.head.appendChild(s);
  }

  C.route('/map3d', function (main) {
    document.body.classList.add('mapmode');
    C.api('/api/map3d').then(function (cfg) {
      if (!cfg.key) {
        main.innerHTML = '<div style="padding:16px"><h1 class="pg">3D course view</h1><div class="card"><p>The 3D view uses Google\'s photorealistic 3D map. It turns on once a Google Maps Platform key is saved.</p>' +
          (C.isMgr() ? '<a class="btn" href="#/settings">Add the key in Settings</a>' : '<p class="small muted">Ask the superintendent to add the key.</p>') + '</div></div>';
        document.body.classList.remove('mapmode'); return;
      }
      main.innerHTML = '<div id="c3d"></div><div class="mtop"><div class="row" style="gap:6px"><select id="h3"><option value="">Fly to hole…</option></select><button class="mlink" id="tour" style="font-size:13px;padding:8px 10px">▶ Course tour</button></div>' +
        '<div class="mchips"><button id="ov" class="on">Surfaces</button><button id="orb">Orbit green</button><button id="stop">Stop</button><a class="mlink" href="#/map" style="text-decoration:none;padding:8px 10px;font-size:13px">2D map</a></div></div><div id="hole3" class="mpanel" hidden></div>';
      loadCesium(function () { build(cfg); });
    }).catch(C.fail);

    function build(cfg) {
      var Ce = window.Cesium;
      var viewer = new Ce.Viewer('c3d', { globe: false, baseLayer: false, baseLayerPicker: false, geocoder: false, timeline: false, animation: false, homeButton: false,
        sceneModePicker: false, navigationHelpButton: false, fullscreenButton: false, infoBox: false, selectionIndicator: false, requestRenderMode: false });
      viewer.scene.skyAtmosphere.show = true;
      main._cleanup3d = function () { try { viewer.destroy(); } catch (e) {} };
      var ground = 90; // ellipsoid height of the course; replaced by a sample from the 3D tiles
      var holes = cfg.holes.filter(function (h) { return h.green_lat != null && h.tee_lat != null; });
      var sel = $('#h3');
      holes.forEach(function (h) { sel.insertAdjacentHTML('beforeend', '<option value="' + h.number + '">Hole ' + h.number + ' · par ' + h.par + (h.yards ? ' · ' + h.yards + ' yd' : '') + '</option>'); });

      Ce.Cesium3DTileset.fromUrl('https://tile.googleapis.com/v1/3dtiles/root.json?key=' + encodeURIComponent(cfg.key), { showCreditsOnScreen: true, maximumScreenSpaceError: 8 })
        .then(function (ts) {
          viewer.scene.primitives.add(ts);
          overview();
          // Find the real ground height once the tiles under the course have loaded.
          setTimeout(function () {
            if (!viewer.scene.sampleHeightSupported) return;
            viewer.scene.sampleHeightMostDetailed([Ce.Cartographic.fromDegrees(cfg.center[1], cfg.center[0])]).then(function (r) {
              if (r[0] && r[0].height != null && isFinite(r[0].height)) { ground = r[0].height; drawOverlays(); }
            }).catch(function () {});
          }, 4000);
          drawOverlays();
        })
        .catch(function (e) {
          $('#c3d').innerHTML = '<div class="card" style="margin:80px 16px">Google did not accept the 3D map request: ' + esc(e.message || e) + '. Check that the Map Tiles API is enabled for the key and that the key allows this site.</div>';
        });

      function overview() {
        var b = cfg.bounds;
        var lat = b ? (b[0][0] + b[1][0]) / 2 : cfg.center[0], lng = b ? (b[0][1] + b[1][1]) / 2 : cfg.center[1];
        viewer.camera.flyTo({ destination: Ce.Cartesian3.fromDegrees(lng, lat - 0.012, ground + 650), orientation: { heading: 0, pitch: Ce.Math.toRadians(-35), roll: 0 }, duration: 2.5 });
      }

      var overlays = [];
      function drawOverlays() {
        overlays.forEach(function (e) { viewer.entities.remove(e); }); overlays = [];
        if (!$('#ov').classList.contains('on')) return;
        cfg.areas.forEach(function (a) {
          if (!a.geo) return;
          var col = Ce.Color.fromCssColorString(KIND_COL[a.kind] || '#9AA5A0').withAlpha(a.kind === 'bunkers' ? 0.55 : 0.35);
          a.geo.forEach(function (p) {
            try {
              overlays.push(viewer.entities.add({ polygon: { hierarchy: Ce.Cartesian3.fromDegreesArray([].concat.apply([], p)), material: col, classificationType: Ce.ClassificationType.CESIUM_3D_TILE } }));
            } catch (e) {}
          });
        });
        holes.forEach(function (h) {
          overlays.push(viewer.entities.add({ position: Ce.Cartesian3.fromDegrees(h.green_lng, h.green_lat, ground + 14),
            label: { text: String(h.number), font: 'bold 18px Figtree, sans-serif', fillColor: Ce.Color.WHITE, outlineColor: Ce.Color.fromCssColorString('#B8322A'), outlineWidth: 5,
              style: Ce.LabelStyle.FILL_AND_OUTLINE, disableDepthTestDistance: Number.POSITIVE_INFINITY, pixelOffset: new Ce.Cartesian2(0, -6) } }));
        });
      }
      $('#ov').onclick = function () { this.classList.toggle('on'); drawOverlays(); };

      // Geometry helpers in degrees
      var bearing = function (a, b) { var y = Math.sin(Ce.Math.toRadians(b[1] - a[1])) * Math.cos(Ce.Math.toRadians(b[0])), x = Math.cos(Ce.Math.toRadians(a[0])) * Math.sin(Ce.Math.toRadians(b[0])) - Math.sin(Ce.Math.toRadians(a[0])) * Math.cos(Ce.Math.toRadians(b[0])) * Math.cos(Ce.Math.toRadians(b[1] - a[1])); return Math.atan2(y, x); };
      var offset = function (p, hdg, m) { var dLat = Math.cos(hdg) * m / 111320, dLng = Math.sin(hdg) * m / (111320 * Math.cos(Ce.Math.toRadians(p[0]))); return [p[0] + dLat, p[1] + dLng]; };
      var dist = function (a, b) { return Ce.Cartesian3.distance(Ce.Cartesian3.fromDegrees(a[1], a[0]), Ce.Cartesian3.fromDegrees(b[1], b[0])); };

      var busy = 0, orbitStop = null;
      function stopAll() { busy++; if (orbitStop) { orbitStop(); orbitStop = null; } viewer.camera.cancelFlight(); }
      function fly(pos, hdg, pitch, h, sec) {
        return new Promise(function (res) {
          viewer.camera.flyTo({ destination: Ce.Cartesian3.fromDegrees(pos[1], pos[0], ground + h), orientation: { heading: hdg, pitch: Ce.Math.toRadians(pitch), roll: 0 },
            duration: sec, easingFunction: Ce.EasingFunction.QUADRATIC_IN_OUT, complete: res, cancel: res });
        });
      }
      function holeInfo(h) {
        var p = $('#hole3'); p.hidden = false;
        p.innerHTML = '<button class="mx">×</button><h3>Hole ' + h.number + ' · par ' + h.par + '</h3><div class="small">' + (h.yards ? h.yards + ' yards' : '') + (h.green_sqft ? ' · green ' + C.num(h.green_sqft, 0) + ' ft²' : '') + '</div>';
        $('.mx', p).onclick = function () { p.hidden = true; };
      }
      // Tee shot view, then glide down the hole to the green.
      function flyHole(h, token) {
        var tee = [h.tee_lat, h.tee_lng], green = [h.green_lat, h.green_lng], hdg = bearing(tee, green), len = dist(tee, green);
        holeInfo(h);
        return fly(offset(tee, hdg + Math.PI, 70), hdg, -18, 45, 2.5)
          .then(function () { return token === busy ? new Promise(function (r) { setTimeout(r, 900); }) : null; })
          .then(function () { return token === busy ? fly(offset(green, hdg + Math.PI, 85), hdg, -28, 40, Math.min(9, Math.max(3.5, len / 55))) : null; });
      }
      sel.onchange = function () {
        var h = holes.find(function (x) { return x.number === +sel.value; }); if (!h) return;
        stopAll(); flyHole(h, busy);
      };
      $('#tour').onclick = function () {
        stopAll(); var token = busy, i = 0;
        var next = function () { if (token !== busy || i >= holes.length) return; var h = holes[i++]; sel.value = h.number; flyHole(h, token).then(function () { setTimeout(next, 1200); }); };
        next();
      };
      $('#orb').onclick = function () {
        var h = holes.find(function (x) { return x.number === +sel.value; }) || holes[0]; if (!h) return;
        stopAll(); holeInfo(h);
        var center = Ce.Cartesian3.fromDegrees(h.green_lng, h.green_lat, ground), hdg = 0;
        var tick = function () { hdg += 0.004; viewer.camera.lookAt(center, new Ce.HeadingPitchRange(hdg, Ce.Math.toRadians(-30), 120)); };
        viewer.clock.onTick.addEventListener(tick);
        orbitStop = function () { viewer.clock.onTick.removeEventListener(tick); viewer.camera.lookAtTransform(Ce.Matrix4.IDENTITY); };
      };
      $('#stop').onclick = function () { stopAll(); };
    }
  }, 'map');

  window.addEventListener('hashchange', function () {
    if (!/^#\/map3d/.test(location.hash)) { var mm = document.querySelector('main'); if (mm && mm._cleanup3d) { mm._cleanup3d(); mm._cleanup3d = null; } }
  });
})(CIQ);
