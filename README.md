# Course IQ

**Golf course operations for the Country Club of Little Rock.** Crew, agronomy, fleet, irrigation, the course map and reports in one phone-first app, in English and Spanish. It's the companion to Clubhouse IQ: Clubhouse IQ runs the buildings and Course IQ runs everything outside them.

Stack: Node 22, Express, SQLite (one file on a persistent disk), vanilla JS front end, Leaflet maps, Google Gemini for AI. It ships with an Android WebView wrapper in `android/`, the same one Clubhouse IQ uses.

---

## What it does

### New in version 3
- **Dawn Plan:** enter the first tee time and see which jobs golfers will catch, when each has to start, and how many people to split it among. Job times are learned from the crew's own timers.
- **Wind lanes:** pin the places where people gather, and the app orders the greens hour by hour so the forecast wind carries away from them. It is a planning aid. The label and the licensed applicator decide.
- **Frost and carts by hole:** an estimate for each green and each hole that adjusts to what the superintendent logs. Nothing reaches the member page until someone presses Post.
- **Check strips:** leave a small untreated patch, look at both sides at 7, 14 and 21 days, and see which products earn their keep on this course.
- **Records that hold up:** finished spray records keep the product details of the day, show every change, and are voided instead of deleted.
- **Nightly backup** on the app's own disk, last 7 kept. It is not a substitute for a copy kept somewhere else.

### Course map (Map tab)
- Full-screen satellite map of the course (Esri World Imagery).
- **One-tap course import from OpenStreetMap.** Brings in greens, tees, fairways, bunkers, water, the driving range and all 18 holes. Acres are measured from the shapes, and each hole gets its par, tee point, green pin, yardage and green size. For CCLR that's 18 holes, 30 greens, 57 tees, 25 fairways and 89 bunkers.
- **Trace tool.** Draw any area on the photo and its acres set themselves. One area can hold many shapes, such as 18 greens.
- **Color the course by:** surface type, days since the last spray, PGR timing (GDD), nitrogen applied this year, or labor dollars per acre.
- **Layers you can turn on and off:**
  - Hole flags
  - Moisture by green: value bubbles up close, colored dots when zoomed out
  - Scouting notes
  - Irrigation repairs
  - Crew members, shown where they started their job
- **Tap a surface** to see its acres, last and next spray, PGR progress, nitrogen and labor cost per acre, with a "Plan a spray here" button.
- **Tap a hole** to see yards, green moisture, green speed and green size.
- **Field tools:**
  - Measure distance (yards and feet) and area
  - Live GPS dot with yards to the nearest green
  - Jump to a hole
  - Drop a note, an irrigation repair, a moisture reading or a green pin where you tap or where you stand
  - Save the course view for everyone

### Crew and labor
- **Daily job board** with hole locations, tee markers, mow pattern, and messages to the crew in English and Spanish.
- **Building the board:**
  - Copy any day from the last week
  - Picking a job fills in its usual area
  - Drag to reorder
  - Frost and rain boards
- **Start and finish timers.** Time is the labor record, priced at each person's wage. Starting a new job finishes the last one.
- **Shop TV board** (`/board.html?k=…`). Bilingual, shows weather and machines that are down, and refreshes every minute. No login needed.
- **PIN kiosk** (`&mode=kiosk`). Clock in and out, then start and finish jobs.
- **Labor reports:** hours and cost by area, job, person and day, plus a 14-day time clock.

### Agronomy
- **Spray and fertilizer planner with live math:**
  - Acres, water, number of tanks, and amount per full tank
  - Total product, cost, and pounds of N per 1,000 ft²
  - Checks against stock on hand
- **Warnings:**
  - Rates above the label rate you entered
  - Fungicide, herbicide or insecticide from the same FRAC/HRAC/IRAC group back to back on the same ground
- **Recording an application:**
  - "Applied" takes product out of inventory; undoing it puts the product back
  - The re-entry interval (REI) shows as a banner until it ends
  - Copy a past application as a new plan
- **PGR timing by growing degree days.** Uses base 0 °C, with the interval set per product. Shows the forecast reapply date.
- **Nutrients:** year-to-date N, P₂O₅ and K₂O per area.
- **Product library:** EPA number, active ingredient, mode-of-action group, REI, restricted-use flag and label rates.
- **Inventory:** receive stock, do physical counts, see history and low-stock alerts.
- **Printable application records** for state inspection: applicator and license, site, target, product, EPA number, rate, amount and weather.

### Weather and disease models
- **Daily weather** from Open-Meteo for the club's coordinates. January 1 to today comes from the archive, plus a 7-day forecast. No key needed.
- **Dollar spot:** the Smith-Kerns probability model, charted with your threshold.
- **Risk ratings** for brown patch, Pythium blight, heat stress and frost delay.
- **Spray window rating** for each forecast day, based on wind, rain, heat and cold.
- **Water:** 7-day deficit (ET minus rain) and year-to-date GDD.

### Fleet
- **Machines with hour meters.** Any operator can post hours.
- **Service by hours, days or whichever comes first.** New machines start with oil, air filter, hydraulic, grease and backlap items.
- **Repairs:**
  - Anyone can report a problem with a photo
  - "Down" takes the machine out of service until it's fixed
  - Each repair records parts, labor and vendor cost
- **Reels:** backlap, spin and relief grind, bedknife and height-of-cut log.
- **Tags and parts:**
  - Printable QR tag for each machine; the same link works on an NFC sticker
  - Parts room with reorder alerts

### Course data
- **Readings:** green speed, moisture, clippings, firmness and soil temp. Enter one value, 6 spots, or all 18 greens at once, then chart the trend.
- **Irrigation:** repair log and pump station log (PSI, GPM, gallons).
- **Member conditions:** course status, cart rules, range and message. Public page at `/conditions.html`.
- **Sensors and integrations.** Any device or script can post readings to `/api/ingest` with the ingest key: soil probes, a weather station, the pump station, or Toro and Deere telematics. Hour meters posted with a machine tag update that machine.

### AI (Gemini, with Anthropic as optional backup)
- Turf photo diagnosis: likely causes, how to confirm, cultural steps, and chemical options with mode-of-action groups.
- Equipment diagnosis, using the machine's history.
- Morning brief.
- Ask Course IQ: free questions answered with the course's own weather and spray history.
- Answers come back in Spanish when the phone is set to Spanish.

### Reports and admin
- **Monthly report** with the crest: labor, applications, nutrients, readings, fleet and spend.
- **Budget vs actual by line.** Actuals come from labor, spray and fleet records.
- **Roles:**

  | Role | Can do |
  |---|---|
  | Admin | Everything |
  | Superintendent | Everything |
  | Assistant | Everything except logins |
  | Mechanic | Fleet and parts |
  | Crew | Their own jobs, report problems, notes, readings |

- **Crew roster:** wages, PINs, language, applicator license and expiry alerts.
- **Backup and restore.**

---

## Run it

```bash
npm install
npm start                 # http://localhost:3000; the first account created is the admin
npm test                  # runs the server on a throwaway database and checks it
npm run demo              # demo mode: sample crew, fleet, sprays, and the course imported from OpenStreetMap
```

## Deploy on Render

1. Push this repo to GitHub, for example `swharris82-dev/course-iq`.
2. In Render, go to **New → Blueprint**, pick the repo, and enter `GEMINI_API_KEY` when asked. `render.yaml` sets up the service, a 1 GB disk and the JWT secret.
3. Open the site and create the first account. That account is the admin.
4. Open the **Map** tab and tap **Import course**. Check par on a couple of holes against the scorecard.
5. Do the rest of the setup:
   - **Settings:** superintendent name and license
   - **Crew roster:** people and PINs
   - **Products:** EPA numbers from the labels
   - **Crew › Shop TV & kiosk:** the links for the shop TV and the kiosk tablet

**Android:** `android/` builds the same wrapper as Clubhouse IQ, pointed at `https://course-iq-sq3q.onrender.com/`. Change `APP_URL` in `android/app/build.gradle` if the address is different.

## Environment

| Variable | What it does |
|---|---|
| `DATA_DIR` | Where the database lives (`/var/data` on Render) |
| `JWT_SECRET` | Signs logins. Render generates it |
| `GEMINI_API_KEY` | AI features |
| `ANTHROPIC_API_KEY` | Optional backup AI |
| `TZ_NAME` | Club time zone. Default `America/Chicago` |
| `ALLOW_SIGNUP` | `false` stops self sign-up |
| `DEMO_MODE` | `true` signs everyone in as a demo superintendent and loads sample data. Never use with real data |

## Notes
- Frost, cart and job-time numbers in the Dawn Plan are estimates. Walk the course before you make the call.
- Course shapes, holes and par come from OpenStreetMap volunteers (© OpenStreetMap contributors, ODbL). Check them against the scorecard: the CCLR import totals par 71, and the official card is par 70.
- Disease and spray-window ratings are model guidance from weather data. Scout to confirm, and always follow the label.
