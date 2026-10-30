import { api, site, el, esc, $, $$, hhmm, pct, plural, longDate, fmtDate, spectrogram, playButton, openRecording, emptyToday, startPage, setStartPage, route } from '../app.js';

const p2 = (n) => String(n).padStart(2, '0');

// Today keeps itself current: every minute, while the tab is visible, it asks for
// the day again and repaints only what changed. The day API is edge-cached for 60 s,
// so polling costs D1 about one query a minute however many people are watching.
const POLL_MS = 60_000;
let timer = null, onVisible = null;
function stopPolling() {
  clearInterval(timer); timer = null;
  if (onVisible) document.removeEventListener('visibilitychange', onVisible);
  onVisible = null;
}
// Hold an update while a clip plays or a recording is open, so nothing moves under the listener.
const busy = () => !!$('[data-playing], .scrim');

export async function render(main, { arg: date }) {
  stopPolling();
  const isDay = !!date;
  main.innerHTML = `<h1 class="h1">${isDay ? esc(longDate(date)) : 'Today'}</h1><p class="today-lede muted">Loading</p>`;
  let d = await api(`/api/v1/journal/day/${date || 'today'}`);

  main.innerHTML = `
    <h1 class="h1">${isDay ? esc(longDate(date)) : 'Today'}</h1>
    <p class="today-lede"></p>
    ${d.is_today ? '<p class="today-upd muted" aria-live="polite"></p>' : ''}
    ${isDay ? '' : `<label class="startpin"><input type="checkbox" ${startPage() === 'today' ? 'checked' : ''}> Open the site on Today <span class="muted">(this browser only)</span></label>`}
    ${isDay ? `<div class="daynav"><a class="pill-neutral" href="/day/${d.prev}">Previous day</a>${d.next ? `<a class="pill-neutral" href="${d.next === site?.today ? '/today' : '/day/' + d.next}">Next day</a>` : ''}<a class="pill-neutral" href="/archive/${date.slice(0, 7)}">Archive</a></div>` : ''}
    <div class="today-stack">
      <section class="cond-grid"></section>

      <section class="dotgrid panel conifer-top">
        <div class="sec-head"><h2 class="h2">Who sang when</h2><div class="legend"></div></div>
        <div class="hint">Hover a dot for the count. Click it to hear those calls.</div>
        <div class="dg-scroll"><div class="dg"></div></div>
        <div class="dg-sel hidden"></div>
      </section>

      <section class="hbh"><h2 class="h2">Hour by hour</h2><div class="hrows"></div></section>
    </div>`;

  const pin = $('.startpin input', main);
  if (pin) pin.onchange = () => setStartPage(pin.checked ? 'today' : 'home');

  const stack = $('.today-stack', main);
  const dg = $('.dg', main), hint = $('.hint', main), selBox = $('.dg-sel', main), hb = $('.hrows', main);
  const defaultHint = 'Hover a dot for the count. Click it to hear those calls.';
  let sel = null; // the open dot: { sci, name, h, n }
  const openChip = new Map(); // hour -> sci of the open chip in that row
  let counts = new Map(); // "sci|hour" -> calls, from the last paint

  // ---- clips, with a timeout, an error you can retry, and no stale overwrites
  async function loadClips(grid, sci, h, { quiet = false, reveal = null } = {}) {
    const token = String(Number(grid.dataset.req || 0) + 1);
    grid.dataset.req = token;
    if (!quiet) grid.innerHTML = '<p class="muted">Loading</p>';
    try {
      const r = await api(`/api/v1/journal/clips?date=${d.date}&sci=${encodeURIComponent(sci)}&hour=${h}&limit=12`);
      if (grid.dataset.req !== token || !grid.isConnected) return; // a later click owns this box now
      fillClips(grid, r.items);
      reveal?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } catch (e) {
      if (grid.dataset.req !== token || !grid.isConnected || quiet) return; // a background refresh keeps what is shown
      grid.innerHTML = `<p class="muted load-err">${e.timeout ? 'The server is slow to answer right now.' : 'These clips could not be loaded.'} <button class="pill-neutral">Try again</button></p>`;
      $('button', grid).onclick = () => loadClips(grid, sci, h, { reveal });
    }
  }

  // ---- lede, conditions, comparison
  function paintText() {
    const st = d.stats, sun = d.sun, c = d.comparison, w = d.conditions;
    $('.today-lede', main).textContent = st.detections
      ? `${plural(st.detections, 'detection')} of ${plural(st.species, 'species', 'species')}${d.is_today ? ' so far today' : ''}. The first was at ${hhmm(st.first_time)}${d.is_today ? '' : `, the last at ${hhmm(st.latest_time)}`}.`
      : d.is_today ? emptyToday(sun) : 'No birds were heard on this day.';
    $('.cond-grid', main).innerHTML = `
      <div class="panel lake-top">
        <div class="top"><h2 class="serif">Conditions at the station</h2>${site?.weather_url ? `<a href="${esc(site.weather_url)}">${esc(site.weather_label || 'Weather')}</a>` : ''}</div>
        <div class="figs">
          <div><div class="v">${w?.temp_f != null ? w.temp_f + '°F' : '&ndash;'}</div><div class="l">Temperature</div></div>
          <div><div class="v">${w ? esc(capFirst(w.wind_text)) : '&ndash;'}</div><div class="l">Wind</div></div>
          <div><div class="v">${w ? (w.rain_today_in ? w.rain_today_in.toFixed(2) + ' in' : 'None') : '&ndash;'}</div><div class="l">Rain today</div></div>
          <div><div class="v">${sun.sunrise ?? '&ndash;'}</div><div class="l">Sunrise</div></div>
          <div><div class="v">${sun.sunset ?? '&ndash;'}</div><div class="l">Sunset</div></div>
        </div>
        ${!w ? `<div class="note">${d.is_today ? 'No weather station is linked.' : 'Past conditions are not kept here.'}</div>` : w.stale ? '<div class="note">The weather station has not reported recently.</div>' : ''}
      </div>
      <div class="panel lake-top">
        <h2 class="serif">Compared with other days</h2>
        <div class="cmp"><span class="a">${esc(c.yesterday_label.replace('yesterday', isDay ? 'the day before' : 'yesterday'))}</span><span class="b">${esc(c.yesterday_detail)}</span></div>
        ${c.typical_label ? `<div class="cmp"><span class="a">${esc(c.typical_label)}</span><span class="b">${esc(c.typical_detail)}</span></div>` : '<div class="note">A typical range appears once the station has a year of history for these dates.</div>'}
      </div>`;
  }
  function setUpdated(failed = false) {
    const u = $('.today-upd', main);
    if (u) u.textContent = `Updated ${hhmm(d.now)}.${failed ? ' Could not check for new birds just now; trying again shortly.' : ' New birds appear on their own.'}`;
  }

  // ---- dot grid
  const cellFor = (sci, h) => $$('.cell', dg).find((c) => c.dataset.sci === sci && Number(c.dataset.h) === h);
  function markSel() {
    $$('.cell.sel', dg).forEach((c) => c.classList.remove('sel'));
    if (sel) cellFor(sel.sci, sel.h)?.classList.add('sel');
  }
  function closeSel() { sel = null; markSel(); selBox.classList.add('hidden'); selBox.innerHTML = ''; }
  function selLabel() { return `<span class="n">${esc(sel.name)}</span> <span class="muted">${p2(sel.h)}:00 to ${p2(sel.h + 1)}:00, ${plural(sel.n, 'call')}</span>`; }
  function selectCell(s, h, n) {
    if (sel && sel.sci === s.sci_name && sel.h === h) return closeSel();
    sel = { sci: s.sci_name, name: s.com_name, h, n };
    markSel();
    selBox.classList.remove('hidden');
    selBox.innerHTML = `<div class="top"><div class="lbl">${selLabel()}</div><button class="pill-neutral">Close</button></div><div class="clips"></div>`;
    $('button', selBox).onclick = closeSel;
    loadClips($('.clips', selBox), s.sci_name, h, { reveal: selBox });
  }
  function paintGrid(fresh) {
    const sun = d.sun, nowH = d.now_hour;
    const sunriseH = sun.sunrise ? Number(sun.sunrise.slice(0, 2)) : 6, sunsetH = sun.sunset ? Number(sun.sunset.slice(0, 2)) : 19;
    const maxTotal = Math.max(1, ...d.species.map((s) => s.total));
    $('.legend', main).innerHTML = `<span><i style="width:8px;height:8px"></i><i style="width:14px;height:14px"></i><i style="width:22px;height:22px"></i>Dot size is calls in that hour</span><span><i class="night"></i>Night</span>${sun.sunrise ? `<span><i class="sunl"></i>Sunrise ${sun.sunrise}, sunset ${sun.sunset}</span>` : ''}`;
    dg.innerHTML = `
      ${sun.sunrise_frac != null ? `<div class="sun" style="left:calc(var(--dg-lead) + (100% - var(--dg-lead)) * ${sun.sunrise_frac})"></div><div class="sun" style="left:calc(var(--dg-lead) + (100% - var(--dg-lead)) * ${sun.sunset_frac})"></div>` : ''}
      <div class="hrow"><span class="lead"></span><span class="end">${d.is_today ? 'Today' : 'Day'}</span>${[...Array(24).keys()].map((h) => `<span class="${h === nowH ? 'now' : ''}">${p2(h)}</span>`).join('')}</div>
      <div class="rows"></div>`;
    const rows = $('.rows', dg);
    for (const s of d.species) {
      const row = el(`<div class="row"><div class="nm"><a href="/species/${s.slug}">${esc(s.com_name)}</a></div></div>`);
      row.append(el(`<div class="tot"><b>${s.total}</b><div class="bar"><div style="width:${(s.total / maxTotal) * 100}%"></div></div></div>`));
      s.hours.forEach((n, h) => {
        const night = h < sunriseH || h > sunsetH;
        const past = !d.is_today || h <= nowH;
        const size = n ? Math.round(7 + Math.sqrt(n / d.max_cell) * 20) : past ? 3 : 0;
        const title = n ? `${s.com_name}, ${p2(h)}:00 to ${p2(h + 1)}:00, ${plural(n, 'call')}` : '';
        const cell = el(`<button class="cell ${night ? 'night' : ''} ${n ? 'has' : ''} ${fresh.has(`${s.sci_name}|${h}`) ? 'fresh' : ''}" data-h="${h}" ${title ? `title="${esc(title)}" aria-label="${esc(title)}"` : 'tabindex="-1" aria-hidden="true"'}><i style="width:${size}px;height:${size}px"></i></button>`);
        cell.dataset.sci = s.sci_name;
        if (n) {
          cell.onmouseenter = () => (hint.textContent = title);
          cell.onmouseleave = () => (hint.textContent = defaultHint);
          cell.onclick = () => selectCell(s, h, n);
        }
        row.append(cell);
      });
      rows.append(row);
    }
    if (!d.species.length) rows.append(el(`<p class="muted" style="padding:12px 0">${d.is_today ? 'Nothing yet. The grid fills in as the day goes on.' : 'Nothing was heard on this day.'}</p>`));
    markSel();
  }

  // ---- hour by hour, newest first. Rows are keyed by hour and rebuilt only when their
  // counts change, so an open chip in an older hour is left exactly as it was.
  function hourRow(h, chips, fresh) {
    const row = el(`<div class="hrow2"><div class="lbl">${p2(h)}:00</div><div class="chips">${chips.map(([s, n]) => `<button class="chip ${fresh.has(`${s.sci_name}|${h}`) ? 'fresh' : ''}" data-sci="${esc(s.sci_name)}" data-name="${esc(s.com_name)}">${esc(s.com_name)} <strong>${n}</strong></button>`).join('')}</div></div>`);
    row.dataset.h = h;
    row.onclick = (e) => {
      const chip = e.target.closest('.chip'); if (!chip) return;
      let box = $('.chip-clips', row);
      if (chip.classList.contains('open')) { chip.classList.remove('open'); box?.remove(); openChip.delete(h); return; }
      $$('.chip.open', row).forEach((x) => x.classList.remove('open'));
      chip.classList.add('open');
      openChip.set(h, chip.dataset.sci);
      if (!box) { box = el('<div class="chip-clips"><div class="clips"></div></div>'); row.append(box); }
      loadClips($('.clips', box), chip.dataset.sci, h);
    };
    return row;
  }
  function paintHours(fresh) {
    const hours = [...Array(24).keys()].filter((h) => d.species.some((s) => s.hours[h])).reverse();
    $('.hbh-empty', hb)?.remove();
    const old = new Map($$('.hrow2', hb).map((r) => [Number(r.dataset.h), r]));
    let prev = null;
    for (const h of hours) {
      const chips = d.species.map((s) => [s, s.hours[h]]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);
      const sig = chips.map(([s, n]) => `${s.sci_name}:${n}`).join('|');
      let row = old.get(h);
      old.delete(h);
      if (!row || row.dataset.sig !== sig) {
        const next = hourRow(h, chips, fresh);
        next.dataset.sig = sig;
        if (row) {
          // carry an open chip and its clips across, then refresh those clips quietly
          const sci = openChip.get(h), box = $('.chip-clips', row);
          const chip = sci && $$('.chip', next).find((c) => c.dataset.sci === sci);
          if (chip && box) { chip.classList.add('open'); next.append(box); loadClips($('.clips', box), sci, h, { quiet: true }); } else openChip.delete(h);
          row.replaceWith(next);
        }
        row = next;
      }
      if (prev ? prev.nextElementSibling !== row : hb.firstElementChild !== row) (prev ? prev.after(row) : hb.prepend(row));
      prev = row;
    }
    old.forEach((r, h) => { r.remove(); openChip.delete(h); });
    if (!hours.length) hb.append(el('<p class="muted hbh-empty">Nothing to show yet.</p>'));
  }

  function paint() {
    const now = new Map(d.species.flatMap((s) => s.hours.map((n, h) => [`${s.sci_name}|${h}`, n])));
    // On the first paint nothing is "new"; afterwards, pulse every hour whose count went up.
    const fresh = new Set(counts.size ? [...now].filter(([k, n]) => n > (counts.get(k) || 0)).map(([k]) => k) : []);
    counts = now;
    paintText();
    paintGrid(fresh);
    paintHours(fresh);
    if (sel) {
      const n = d.species.find((s) => s.sci_name === sel.sci)?.hours[sel.h] || 0;
      if (n !== sel.n) { sel.n = n; $('.lbl', selBox).innerHTML = selLabel(); loadClips($('.clips', selBox), sel.sci, sel.h, { quiet: true }); }
    }
    setUpdated();
  }

  paint();
  // auto-scroll so the first active hours are in view
  const sc = $('.dg-scroll', main);
  requestAnimationFrame(() => { if (sc.scrollWidth > sc.clientWidth) { const firstH = Math.min(...d.species.flatMap((s) => s.hours.map((n, h) => (n ? h : 99))), 5); const colW = (sc.scrollWidth - parseFloat(getComputedStyle(dg).getPropertyValue('--dg-lead'))) / 24; sc.scrollLeft = Math.max(0, colW * Math.max(0, firstH - 1)); } });

  if (!d.is_today) return;
  async function poll() {
    if (!stack.isConnected) return stopPolling(); // the reader has moved to another page
    if (document.hidden || busy()) return;
    let nd;
    try { nd = await api('/api/v1/journal/day/today'); } catch { if (stack.isConnected) setUpdated(true); return; }
    if (!stack.isConnected || busy()) return;
    if (nd.date !== d.date) { stopPolling(); return route(); } // past midnight: start the new day
    const changed = nd.stats.detections !== d.stats.detections || nd.stats.latest_time !== d.stats.latest_time || nd.now_hour !== d.now_hour;
    d = nd;
    if (changed) paint(); else { paintText(); setUpdated(); }
  }
  timer = setInterval(poll, POLL_MS);
  onVisible = () => { if (!document.hidden) poll(); };
  document.addEventListener('visibilitychange', onVisible);
}

function capFirst(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

export function fillClips(grid, items) {
  grid.innerHTML = '';
  if (!items.length) { grid.innerHTML = '<p class="muted">No clips on file for this hour.</p>'; return; }
  items.forEach((c, i) => {
    const card = el(`<div class="clipcard"><span class="pslot"></span><div class="specslot"></div><div class="m"><b>${hhmm(c.time)}</b><span>${pct(c.confidence)}</span></div></div>`);
    const spec = spectrogram(c.png);
    $('.specslot', card).replaceWith(spec);
    $('.pslot', card).replaceWith(playButton('play36', c.audio, spec));
    $('.m', card).style.cursor = 'pointer';
    $('.m', card).onclick = () => openRecording(items, i, { returnTo: card });
    grid.append(card);
  });
}
