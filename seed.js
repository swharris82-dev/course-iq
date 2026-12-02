// Starting data. defaults() runs on every boot and only fills empty tables.
// demo() loads a realistic sample crew, fleet and spray history for showing the app.
const { db, getSetting, setSetting, today } = require('./db');

function defaults() {
  const set = (k, v) => { if (getSetting(k, null) === null) setSetting(k, v); };
  set('club_name', process.env.CLUB_NAME || 'Country Club of Little Rock');
  set('club_city', 'Little Rock, AR');
  set('state', 'AR');
  set('lat', '34.7750');
  set('lng', '-92.3215');
  set('gdd_base', '0');               // PGR models use base 0 C (32 F)
  set('pgr_gdd_default', '200');      // GDD (C) between trinexapac apps on bentgrass greens; edit per product
  set('dollar_spot_threshold', '20'); // Smith-Kerns probability, percent
  set('fiscal_start_month', '1');
  set('flyover_address', '4200 Country Club Blvd, Little Rock, AR 72207');
  set('flyover_video_id', 'UNBu-rxgDg8BTeFncD5DOy'); // requested from Google Aerial View 2026-12-02
  set('ingest_key', require('crypto').randomBytes(18).toString('hex'));

  if (!db.prepare('SELECT COUNT(*) c FROM areas').get().c) {
    // Acres are placeholders until the superintendent enters the real numbers.
    const areas = [
      ['Greens', 'greens', 2.8, 1], ['Practice Green', 'greens', 0.25, 2], ['Tees', 'tees', 2.5, 3],
      ['Fairways', 'fairways', 28, 4], ['Approaches & Collars', 'fairways', 3, 5], ['Rough', 'rough', 60, 6],
      ['Bunkers', 'bunkers', 2, 7], ['Driving Range', 'practice', 6, 8], ['Clubhouse Grounds', 'grounds', 3, 9],
      ['Tennis & Pool Grounds', 'tennis', 1.5, 10], ['Maintenance Facility', 'other', 0.5, 11]
    ];
    const ins = db.prepare('INSERT INTO areas (name,kind,acres,sort) VALUES (?,?,?,?)');
    areas.forEach(a => ins.run(...a));
    setSetting('areas_estimated', '1');
  }

  if (!db.prepare('SELECT COUNT(*) c FROM task_types').get().c) {
    const tasks = [
      ['Mow greens', 'Cortar greens', 'greens', 150, '#1F6E43'], ['Roll greens', 'Rolar greens', 'greens', 90, '#2C8A57'],
      ['Change cups', 'Cambiar hoyos', 'greens', 120, '#0E5A8A'], ['Mow tees', 'Cortar tees', 'tees', 150, '#3D7F3A'],
      ['Move tee markers', 'Mover marcas de tee', 'tees', 60, '#5A8F2E'], ['Mow fairways', 'Cortar fairways', 'fairways', 240, '#4E8B2C'],
      ['Mow approaches', 'Cortar approaches', 'fairways', 120, '#6A9B2A'], ['Mow rough', 'Cortar rough', 'rough', 300, '#7B8F2A'],
      ['Rake bunkers', 'Rastrillar bunkers', 'bunkers', 180, '#B08A3E'], ['Edge bunkers', 'Orillar bunkers', 'bunkers', 240, '#9C7630'],
      ['Hand water', 'Regar a mano', 'greens', 180, '#2477B3'], ['Syringe greens', 'Refrescar greens', 'greens', 90, '#3A8FCB'],
      ['Spray', 'Fumigar', '', 240, '#8A3FB0'], ['Spread fertilizer', 'Fertilizar', '', 180, '#A0522D'],
      ['Topdress', 'Arenar', 'greens', 180, '#C2A15A'], ['Aerify', 'Airear', '', 480, '#6B4E2E'],
      ['Fill divots', 'Rellenar divots', 'fairways', 180, '#7E6A3A'], ['Blow debris', 'Soplar hojas', '', 180, '#5F6B73'],
      ['String trim', 'Desorillar', '', 240, '#56723A'], ['Course setup', 'Preparar campo', '', 120, '#2D5E8C'],
      ['Trash & ball washers', 'Basura y lavapelotas', '', 90, '#666'], ['Landscape beds', 'Jardineras', 'grounds', 240, '#7A3E5C'],
      ['Irrigation repair', 'Reparar riego', '', 240, '#1C5F9E'], ['Equipment repair', 'Reparar equipo', '', 240, '#8C2F2F'],
      ['Grind reels', 'Afilar carretes', '', 180, '#4A4A6A'], ['Range picking', 'Recoger pelotas', 'practice', 120, '#3B6E8F'],
      ['Frost delay', 'Retraso por helada', '', 60, '#7FA7C9'], ['Rain cleanup', 'Limpieza por lluvia', '', 180, '#557799']
    ];
    const ins = db.prepare('INSERT INTO task_types (name,name_es,area_kind,minutes,color,sort) VALUES (?,?,?,?,?,?)');
    tasks.forEach((t, i) => ins.run(...t, i));
  }

  if (!db.prepare('SELECT COUNT(*) c FROM holes').get().c) {
    const ins = db.prepare('INSERT INTO holes (number,par) VALUES (?,4)');
    for (let i = 1; i <= 18; i++) ins.run(i);
  }
}

function demo() {
  if (db.prepare('SELECT COUNT(*) c FROM staff').get().c) return 0;
  let n = 0;
  const staffRows = [
    ['Marcus Bell', 'Assistant Superintendent', 24, 'en', 'AR-12345'], ['José Hernández', 'Crew Lead', 18.5, 'es', ''],
    ['Luis Ortega', 'Crew', 15, 'es', ''], ['Miguel Santos', 'Crew', 15, 'es', ''], ['Tyler Reed', 'Crew', 14.5, 'en', ''],
    ['Andre Watkins', 'Spray Tech', 19, 'en', 'AR-55821'], ['Carlos Ruiz', 'Crew', 15, 'es', ''], ['Dale Pruitt', 'Equipment Manager', 26, 'en', '']
  ];
  const sIns = db.prepare('INSERT INTO staff (name,position,wage,lang,license_no,pin,sort) VALUES (?,?,?,?,?,?,?)');
  staffRows.forEach((s, i) => { sIns.run(...s, String(1001 + i), i); n++; });

  const eq = [
    ['GM-1', 'Greensmaster 1', 'greens_mower', 'Toro', 'Greensmaster 3150-Q', 2019, 1450, 3, '0.110"'],
    ['GM-2', 'Greensmaster 2', 'greens_mower', 'Toro', 'Greensmaster 3150-Q', 2019, 1388, 3, '0.110"'],
    ['TM-1', 'Tee Mower', 'tee_mower', 'Toro', 'Greensmaster 3250-D', 2017, 2210, 3, '0.350"'],
    ['FM-1', 'Fairway Mower 1', 'fairway_mower', 'Toro', 'Reelmaster 5510-D', 2020, 1810, 5, '0.450"'],
    ['FM-2', 'Fairway Mower 2', 'fairway_mower', 'John Deere', '7500A E-Cut Hybrid', 2018, 2604, 5, '0.450"'],
    ['RM-1', 'Rough Mower', 'rough_mower', 'Toro', 'Groundsmaster 4500-D', 2016, 3302, 5, '1.75"'],
    ['SP-1', 'Sprayer', 'sprayer', 'Toro', 'Multi Pro 5800-G', 2021, 640, 0, ''],
    ['BR-1', 'Bunker Rake', 'bunker_rake', 'Toro', 'Sand Pro 5040', 2018, 1902, 0, ''],
    ['UV-1', 'Workman 1', 'utility', 'Toro', 'Workman HDX', 2019, 2750, 0, ''],
    ['UV-2', 'Gator 1', 'utility', 'John Deere', 'Gator TX', 2020, 1510, 0, ''],
    ['TD-1', 'Topdresser', 'topdresser', 'Toro', 'ProPass 200', 2015, 410, 0, ''],
    ['AE-1', 'Aerifier', 'aerifier', 'Toro', 'ProCore 648', 2017, 520, 0, '']
  ];
  const eIns = db.prepare('INSERT INTO equipment (tag,name,kind,make,model,year,hours,reels,hoc) VALUES (?,?,?,?,?,?,?,?,?)');
  const pmIns = db.prepare('INSERT INTO pm_items (equipment_id,title,every_hours,every_days,last_hours,last_day,parts) VALUES (?,?,?,?,?,?,?)');
  eq.forEach(e => {
    const id = eIns.run(...e).lastInsertRowid; n++;
    const hrs = e[6];
    pmIns.run(id, 'Engine oil and filter', 100, 180, hrs - 92, null, 'Oil 10W-30, oil filter');
    pmIns.run(id, 'Hydraulic oil and filter', 800, 365, hrs - 410, null, 'Hydraulic fluid, filter');
    pmIns.run(id, 'Air filter', 200, 0, hrs - 180, null, 'Air filter element');
    if (e[7]) pmIns.run(id, 'Backlap and check cut', 50, 14, hrs - 30, null, 'Lapping compound');
  });
  db.prepare("UPDATE equipment SET status='down', status_note='Hydraulic leak at right reel motor' WHERE tag='FM-2'").run();
  const fm2 = db.prepare("SELECT id FROM equipment WHERE tag='FM-2'").get().id;
  db.prepare(`INSERT INTO repairs (equipment_id,title,description,priority,status,reported_by) VALUES (?,?,?,?,?,?)`)
    .run(fm2, 'Hydraulic leak, #5 reel motor', 'Drip on fairway 7 after mowing. Hose at reel motor fitting weeping.', 'down', 'parts', 'Luis Ortega');

  const products = [
    ['Primo Maxx', 'pgr', 'Syngenta', 'trinexapac-ethyl', '', 'fl oz', 2.1, 0.125, 0.25, 'k', 0, 200],
    ['Heritage TL', 'fungicide', 'Syngenta', 'azoxystrobin', '11', 'fl oz', 4.6, 1, 2, 'k', 0, 0],
    ['Daconil Action', 'fungicide', 'Syngenta', 'chlorothalonil', 'M5', 'fl oz', 0.95, 2, 3.5, 'k', 12, 0],
    ['Banner Maxx II', 'fungicide', 'Syngenta', 'propiconazole', '3', 'fl oz', 1.35, 1, 2, 'k', 24, 0],
    ['Specticle FLO', 'herbicide', 'Envu', 'indaziflam', '29', 'fl oz', 9.8, 8, 16, 'acre', 0, 0],
    ['Acelepryn', 'insecticide', 'Syngenta', 'chlorantraniliprole', '28', 'fl oz', 5.2, 8, 16, 'acre', 0, 0],
    ['Revolution', 'wetting_agent', 'Aquatrols', 'surfactant blend', '', 'fl oz', 0.55, 0.37, 0.55, 'k', 0, 0],
    ['18-3-18 Greens Grade', 'fertilizer', 'Lebanon', 'urea, SOP', '', 'lb', 0.62, 2, 4, 'k', 0, 0],
    ['UAN 28-0-0 Liquid', 'fertilizer', 'Harrell\'s', 'urea ammonium nitrate', '', 'fl oz', 0.04, 3, 6, 'k', 0, 0]
  ];
  const pIns = db.prepare(`INSERT INTO products (name,type,maker,active_ing,moa_code,unit,unit_cost,rate_low,rate_high,rate_basis,rei_hours,gdd_interval,on_hand,reorder_at,n_pct,k_pct,lbs_per_gal)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  products.forEach(p => {
    const fert = p[1] === 'fertilizer';
    pIns.run(...p, fert ? 2000 : 320, fert ? 400 : 64, p[0].startsWith('18') ? 18 : p[0].startsWith('UAN') ? 28 : 0,
      p[0].startsWith('18') ? 18 : 0, p[0].startsWith('UAN') ? 10.66 : 0); n++;
  });

  // A board for today
  const t = today();
  const board = db.prepare(`INSERT INTO boards (day,title,notes,notes_es,hole_loc,tee_loc,mow_pattern,created_by) VALUES (?,?,?,?,?,?,?,?)`)
    .run(t, 'Morning', 'Member-guest Saturday. Greens double cut, roll after.', 'Torneo el sábado. Greens doble corte, rolar después.', 'Set 3 (back)', 'Blue markers back', '10 to 4 o\'clock', 'Demo').lastInsertRowid;
  const area = k => db.prepare('SELECT id FROM areas WHERE name=?').get(k).id;
  const task = k => db.prepare('SELECT id FROM task_types WHERE name=?').get(k).id;
  const staff = k => db.prepare('SELECT id FROM staff WHERE name=?').get(k).id;
  const eqId = k => db.prepare('SELECT id FROM equipment WHERE tag=?').get(k).id;
  const aIns = db.prepare('INSERT INTO assignments (board_id,staff_id,task_id,area_id,equipment_id,notes,sort) VALUES (?,?,?,?,?,?,?)');
  [['José Hernández', 'Mow greens', 'Greens', 'GM-1', 'Front 9, double cut'], ['Luis Ortega', 'Mow greens', 'Greens', 'GM-2', 'Back 9, double cut'],
   ['Miguel Santos', 'Change cups', 'Greens', null, 'Set 3'], ['Tyler Reed', 'Mow fairways', 'Fairways', 'FM-1', '10 to 4 pattern'],
   ['Carlos Ruiz', 'Rake bunkers', 'Bunkers', 'BR-1', ''], ['Andre Watkins', 'Spray', 'Greens', 'SP-1', 'Fungicide + PGR, see spray sheet'],
   ['Dale Pruitt', 'Equipment repair', 'Maintenance Facility', 'FM-2', 'Reel motor hose']].forEach((a, i) =>
    aIns.run(board, staff(a[0]), task(a[1]), area(a[2]), a[3] ? eqId(a[3]) : null, a[4], i));

  // Two weeks of finished labor and two sprays, so reports and charts have data.
  for (let d = 14; d >= 1; d--) {
    const day = shift(t, -d);
    const b = db.prepare('INSERT INTO boards (day,title,created_by) VALUES (?,?,?)').run(day, 'Morning', 'Demo').lastInsertRowid;
    [['José Hernández', 'Mow greens', 'Greens', 150], ['Luis Ortega', 'Rake bunkers', 'Bunkers', 170], ['Tyler Reed', 'Mow fairways', 'Fairways', 230],
     ['Miguel Santos', 'Mow rough', 'Rough', 290], ['Carlos Ruiz', 'Blow debris', 'Rough', 200], ['Andre Watkins', 'Hand water', 'Greens', 120]].forEach((a, i) => {
      const s = db.prepare('SELECT * FROM staff WHERE name=?').get(a[0]);
      const st = `${day} 12:30:00`, en = `${day} ${String(12 + Math.floor((30 + a[3]) / 60)).padStart(2, '0')}:${String((30 + a[3]) % 60).padStart(2, '0')}:00`;
      db.prepare(`INSERT INTO assignments (board_id,staff_id,task_id,area_id,status,started_at,ended_at,minutes,wage,sort) VALUES (?,?,?,?,'done',?,?,?,?,?)`)
        .run(b, s.id, task(a[1]), area(a[2]), st, en, a[3] + (d % 3) * 10, s.wage, i);
    });
    // Greens readings
    db.prepare(`INSERT INTO readings (day,area_id,kind,value,by) VALUES (?,?,?,?,?)`).run(day, area('Greens'), 'green_speed', +(10.4 + Math.sin(d) * 0.5).toFixed(1), 'Marcus Bell');
    db.prepare(`INSERT INTO readings (day,area_id,kind,value,by) VALUES (?,?,?,?,?)`).run(day, area('Greens'), 'moisture', +(24 + Math.cos(d) * 3).toFixed(1), 'Marcus Bell');
    db.prepare(`INSERT INTO readings (day,area_id,kind,value,by) VALUES (?,?,?,?,?)`).run(day, area('Greens'), 'clippings', +(1.6 + Math.sin(d / 2) * 0.4).toFixed(2), 'Marcus Bell');
  }

  // Two finished sprays and one planned, so the spray log, PGR tracker and nutrient totals have data.
  const ag = require('./agronomy');
  const prod = k => db.prepare('SELECT id FROM products WHERE name=?').get(k).id;
  const sp = eqId('SP-1'), andre = staff('Andre Watkins');
  const a1 = ag.saveApp(null, { day: shift(t, -12), title: 'Greens fungicide + PGR', target: 'Dollar spot prevention, growth regulation', applicator_id: andre, equipment_id: sp,
    carrier_gpa: 87, tank_size: 300, start_time: '06:15', end_time: '07:40', temp_f: 64, wind_mph: 4, wind_dir: 'S', humidity: 78, sky: 'Clear',
    areas: [{ area_id: area('Greens') }, { area_id: area('Practice Green') }],
    products: [{ product_id: prod('Daconil Action'), rate: 3, rate_basis: 'k' }, { product_id: prod('Primo Maxx'), rate: 0.125, rate_basis: 'k' }, { product_id: prod('UAN 28-0-0 Liquid'), rate: 3, rate_basis: 'k' }] }, 'Demo');
  ag.setDone(a1, true, 'Demo');
  const a2 = ag.saveApp(null, { day: shift(t, -5), title: 'Fairway fertilizer', target: 'Fall feeding', applicator_id: andre, equipment_id: null,
    start_time: '07:00', end_time: '10:30', temp_f: 58, wind_mph: 6, wind_dir: 'NW', areas: [{ area_id: area('Fairways') }],
    products: [{ product_id: prod('18-3-18 Greens Grade'), rate: 2.7, rate_basis: 'k' }] }, 'Demo');
  ag.setDone(a2, true, 'Demo');
  ag.saveApp(null, { day: shift(t, 1), title: 'Greens fungicide rotation', target: 'Dollar spot', applicator_id: andre, equipment_id: sp, carrier_gpa: 87, tank_size: 300,
    areas: [{ area_id: area('Greens') }], products: [{ product_id: prod('Banner Maxx II'), rate: 1, rate_basis: 'k' }, { product_id: prod('Primo Maxx'), rate: 0.125, rate_basis: 'k' }] }, 'Demo');
  db.prepare("INSERT INTO conditions (course,carts,range,message,by) VALUES ('open','ninety','open','Greens double cut and rolled for member-guest. Carts 90 degree on 4, 9 and 16.','Demo')").run();
  db.prepare("INSERT INTO irrigation (kind,hole,head,title,status,by,day) VALUES ('repair','7','F7-12','Head stuck on, weeping at swing joint','open','Luis Ortega',?)").run(t);
  db.prepare("INSERT INTO irrigation (kind,title,psi,gpm,gallons,status,by,day) VALUES ('pump_log','Pump station morning check',118,640,182000,'done','Marcus Bell',?)").run(shift(t, -1));
  db.prepare("INSERT INTO parts (name,part_no,fits,vendor,on_hand,reorder_at,unit_cost) VALUES ('Bedknife, tournament','115-1880','GM-1, GM-2','Professional Turf Products',4,6,38.5)").run();
  db.prepare("INSERT INTO parts (name,part_no,fits,vendor,on_hand,reorder_at,unit_cost) VALUES ('Oil filter','125-7025','Toro Kubota diesels','Professional Turf Products',9,4,11.2)").run();
  db.prepare("INSERT INTO geonotes (lat,lng,hole,kind,title,body,by) VALUES (NULL,NULL,'12','disease','Spots on 12 green, back left','Straw colored spots about 2 inches, mycelium early morning','Marcus Bell')").run();
  return n;
}

function shift(day, n) {
  const d = new Date(day + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

// After the course is on the map: moisture on each green and crew where they started work.
function demoMap() {
  const t = today();
  const holes = db.prepare('SELECT * FROM holes WHERE green_lat IS NOT NULL ORDER BY number').all();
  const greens = db.prepare("SELECT id FROM areas WHERE name='Greens'").get();
  const ins = db.prepare("INSERT INTO readings (day,area_id,spot,kind,value,by) VALUES (?,?,?,?,?,?)");
  holes.forEach(h => {
    ins.run(t, greens && greens.id, 'Green ' + h.number, 'moisture', +(17 + ((h.number * 7) % 15) + (h.number % 3) * 0.6).toFixed(1), 'Marcus Bell');
    ins.run(t, greens && greens.id, 'Green ' + h.number, 'green_speed', +(10.2 + ((h.number * 3) % 9) / 10).toFixed(1), 'Marcus Bell');
  });
  const jobs = db.prepare("SELECT a.id FROM assignments a JOIN boards b ON b.id=a.board_id WHERE b.day=? ORDER BY a.sort").all(t);
  jobs.slice(0, 5).forEach((j, i) => {
    const h = holes[(i * 4 + 2) % Math.max(1, holes.length)];
    if (!h) return;
    db.prepare("UPDATE assignments SET status='working', started_at=datetime('now','-' || ? || ' minutes'), lat=?, lng=? WHERE id=?")
      .run(20 + i * 15, h.green_lat + 0.0002 * (i - 2), h.green_lng + 0.0002, j.id);
  });
  const note = db.prepare("SELECT id FROM geonotes LIMIT 1").get();
  const h12 = holes.find(h => h.number === 12);
  if (note && h12) db.prepare('UPDATE geonotes SET lat=?, lng=? WHERE id=?').run(h12.green_lat + 0.00008, h12.green_lng - 0.00006, note.id);
  const h7 = holes.find(h => h.number === 7);
  if (h7) db.prepare("UPDATE irrigation SET lat=?, lng=? WHERE kind='repair'").run(h7.green_lat - 0.0004, h7.green_lng + 0.0001);
}

module.exports = { defaults, demo, demoMap, shift };
