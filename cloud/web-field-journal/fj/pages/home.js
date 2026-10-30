import { api, site, el, esc, $, $$, hhmm, pct, fmtDate, plural, photoBox, spectrogram, playButton, playPill, emptyToday, busy, startPolling } from '../app.js';

const MONTH_LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

export function heardStrip(levels, nowMonth) {
  return `<div><div class="heard">${levels.map((v, i) => `<div class="lv${v} ${i === nowMonth ? 'now' : ''}" title="${esc(MONTH_LETTERS[i])}"></div>`).join('')}</div>
    <div class="heard-l">${MONTH_LETTERS.map((l) => `<span>${l}</span>`).join('')}</div></div>`;
}

const plateFoot = (p) => (p.today ? `${p.today} today, ${p.week} this week` : `${p.week} this week`);

export function plate(p, { big = false, nowMonth }) {
  const art = el(`<article class="plate ${big ? 'big' : ''}">
    <div class="pslot"></div>
    <div class="body">
      <div><a class="name" href="/species/${p.slug}">${esc(p.com_name)}</a><div class="sci">${esc(p.sci_name)}</div></div>
      <div class="clip"></div>
      ${heardStrip(p.levels, nowMonth)}
      <div class="foot"><span>${plateFoot(p)}</span><span class="muted">${esc(p.presence)}</span></div>
    </div></article>`);
  const ph = photoBox(p.sci_name, { href: `/species/${p.slug}`, clip: p.best, alt: p.com_name });
  $('.pslot', art).replaceWith(ph.box);
  const spec = spectrogram(p.best?.png ?? null);
  $('.clip', art).append(playButton('play36', p.best?.audio ?? null, spec, `Play ${p.com_name}`), spec);
  return art;
}

// This Week keeps itself current like Today (startPolling in app.js). Each part is keyed
// by species, so an update rebuilds only what changed: photos are not refetched and
// nothing playing is cut off.
export async function render(main) {
  main.innerHTML = `<section><h1 class="h1">This week at the station</h1><p class="lede">${esc(site?.tagline || '')}</p></section><div class="skel-plates">${'<div class="skel skel-plate"></div>'.repeat(4)}</div>`;
  let d = await api('/api/v1/journal/home');

  main.innerHTML = `
    <section><h1 class="h1">This week at the station</h1><p class="lede">${esc(site?.tagline || '')}</p><p class="today-upd muted" aria-live="polite"></p></section>
    <section class="hero-slot"></section>

    <section class="section">
      <div class="sec-head ruled"><h2 class="h2">This week's birds</h2><span class="muted plates-n"></span></div>
      <div class="plates"></div>
    </section>

    <section class="newquiet"></section>

    <section class="todaystrip panel"></section>`;

  const grid = $('.plates', main);
  let heroKey = null; // species and clip on show in the hero, or 'empty'
  const tileKeys = {}; // mosaic figure -> species on show
  const plates = new Map(); // species -> { el, key }

  function heroLabel(h) { return { recent: 'Most heard in the last two hours', today: 'Most heard today' }[h.basis] ?? 'Most heard this week'; }
  function heroReading(h) { return `${h.presence}. ${h.recent ? `Heard ${plural(h.recent, 'time')} in the last two hours, ${h.today} today.` : h.today ? `Heard ${plural(h.today, 'time')} today.` : 'Not heard yet today.'}`; }

  function paintHero() {
    const h = d.hero;
    if (!h) {
      if (heroKey !== 'empty') $('.hero-slot', main).replaceWith(el(`<section class="section hero-slot"><p class="empty"></p></section>`));
      $('.hero-slot .empty', main).textContent = `Nothing has been heard in the last seven days.${d.sun.sunrise ? ` Sunrise at the station is at ${d.sun.sunrise}.` : ''}`;
      heroKey = 'empty';
      for (const k in tileKeys) delete tileKeys[k];
      return;
    }
    if (heroKey === null || heroKey === 'empty') {
      $('.hero-slot', main).replaceWith(el(`<section class="hero hero-slot"><div class="hero-l"></div><div class="mosaic"><figure class="most"></figure><figure class="runner"></figure><figure class="rare"></figure><div class="tile"></div></div></section>`));
      heroKey = '';
    }
    const hl = $('.hero-l', main);
    const key = `${h.sci_name}|${h.best?.file_name ?? ''}`;
    if (key !== heroKey) {
      hl.innerHTML = `
        <div class="label"></div>
        <div>
          <a class="name h1-big serif" href="/species/${h.slug}">${esc(h.com_name)}</a>
          <div class="sci">${esc(h.sci_name)}</div>
          <p class="reading"></p>
        </div>
        <div class="hero-clip">
          <div class="specslot"></div>
          <div class="row"><span class="pillslot"></span><span class="num">${h.best ? `${h.best.date === d.today ? 'Today' : fmtDate(h.best.date)} ${hhmm(h.best.time)}, ${pct(h.best.confidence)} confidence` : 'No recording yet'}</span></div>
        </div>`;
      const spec = spectrogram(h.best?.png ?? null, { conifer: true });
      $('.specslot', hl).replaceWith(spec);
      $('.pillslot', hl).replaceWith(playPill('Hear it', h.best?.audio ?? null, spec));
      heroKey = key;
    }
    $('.label', hl).textContent = heroLabel(h);
    $('.reading', hl).textContent = heroReading(h);

    for (const [cls, label, sp] of [['most', 'Most heard', d.mosaic.most], ['runner', 'Runner-up', d.mosaic.runner_up], ['rare', 'Rarest this week', d.mosaic.rarest]]) {
      const fig = $(`.mosaic figure.${cls}`, main);
      const k = sp?.sci_name ?? '';
      if (tileKeys[cls] !== k) {
        const next = el(mosaicCell(label, sp, cls));
        if (sp) {
          const ph = photoBox(sp.sci_name, { href: `/species/${sp.slug}`, clip: sp.best, alt: sp.com_name });
          $('.pslot', next).replaceWith(ph.box);
          $('figcaption', next).replaceWith(ph.credit);
        }
        fig.replaceWith(next);
        tileKeys[cls] = k;
      } else if (sp) $('.w', fig).textContent = `${sp.week} this week`;
    }
    const ts = d.today_stats, cmp = d.comparison, condText = d.conditions?.summary;
    $('.mosaic .tile', main).innerHTML = `
      <div class="head">${ts.detections ? `Today so far: ${plural(ts.detections, 'detection')} of ${plural(ts.species, 'species', 'species')}.` : esc(emptyToday(d.sun))}</div>
      <div class="blk">${condText ? `<div><b>${esc(condText)}</b></div>` : ''}<div>${d.sun.sunrise ? `Sunrise ${d.sun.sunrise}, sunset ${d.sun.sunset}` : ''}</div></div>
      <div class="blk"><div><b>${esc(cmp.yesterday_label)}</b>, ${esc(cmp.yesterday_detail)}</div>${cmp.typical_label ? `<div><b>${esc(cmp.typical_label)}</b></div>` : ''}</div>
      <div class="foot"><a href="/today">Today</a></div>`;
  }

  function paintPlates() {
    const nowMonth = Number(d.today.slice(5, 7)) - 1;
    const uniform = localStorage.getItem('fj-plates') === 'uniform';
    $('.plates-n', main).textContent = d.plates.length ? `${plural(d.plates.length, 'species', 'species')}, ${fmtDate(d.week.from)} to ${fmtDate(d.week.to)}.` : '';
    $('.plates > p.muted', main)?.remove();
    const seen = new Set();
    d.plates.forEach((p, i) => {
      const key = `${p.best?.file_name ?? ''}|${p.levels.join('')}|${nowMonth}|${p.presence}`;
      let rec = plates.get(p.sci_name);
      if (!rec || rec.key !== key) {
        const node = plate(p, { nowMonth });
        rec?.el.replaceWith(node);
        rec = { el: node, key };
        plates.set(p.sci_name, rec);
      } else $('.foot span', rec.el).textContent = plateFoot(p);
      rec.el.classList.toggle('big', i === 0 && !uniform);
      if (grid.children[i] !== rec.el) grid.insertBefore(rec.el, grid.children[i] ?? null);
      seen.add(p.sci_name);
    });
    for (const [sci, rec] of plates) if (!seen.has(sci)) { rec.el.remove(); plates.delete(sci); }
    if (!d.plates.length) grid.innerHTML = '<p class="muted">No detections in the last seven days.</p>';
  }

  function paintRest() {
    $('.newquiet', main).innerHTML = `
      <div class="new"><h2 class="h2 lake">New this week</h2><p class="lede">Heard this week but not last week.</p>
        ${d.new_this_week.map((s) => `<div class="row"><a class="n" href="/species/${s.slug}">${esc(s.com_name)}</a><span class="note">${s.returning ? 'Back since' : 'First heard'} ${fmtDate(s.first_date)}</span></div>`).join('') || '<p class="muted">No new arrivals this week.</p>'}
      </div>
      <div class="quiet"><h2 class="h2">Quiet this week</h2><p class="lede">Heard last week, not since.</p>
        ${d.quiet_this_week.map((s) => `<div class="row"><span class="n">${esc(s.com_name)}</span><span class="note">Last heard ${fmtDate(s.last_date)}</span></div>`).join('') || '<p class="muted">Everyone from last week is still around.</p>'}
      </div>`;
    const ts = d.today_stats, condText = d.conditions?.summary;
    $('.todaystrip', main).innerHTML = `
      <p>${ts.detections ? `Today so far: ${plural(ts.detections, 'detection')} of ${plural(ts.species, 'species', 'species')}. The first was at ${hhmm(ts.first_time)}, the latest at ${hhmm(ts.latest_time)}.` : esc(emptyToday(d.sun))}${condText ? ` <span class="muted">${esc(condText)}.</span>` : ''}</p>
      <a class="pill-outline" href="/today">Today</a>`;
  }

  function setUpdated(failed = false) {
    $('.today-upd', main).textContent = `Updated ${hhmm(d.now)}.${failed ? ' Could not check for new birds just now; trying again shortly.' : ' This page keeps itself current.'}`;
  }

  function paint() { paintHero(); paintPlates(); paintRest(); setUpdated(); }
  paint();

  startPolling(grid, async () => {
    let nd;
    try { nd = await api('/api/v1/journal/home'); } catch { if (grid.isConnected) setUpdated(true); return; }
    if (!grid.isConnected || busy()) return;
    d = nd;
    paint();
  });
}

function mosaicCell(label, sp, cls) {
  if (!sp) return `<figure class="${cls}"><div class="cap"><b>${label}</b></div><div class="photo empty"></div><figcaption class="credit"></figcaption></figure>`;
  return `<figure class="${cls}"><div class="cap"><b>${label}</b> <span class="n">${esc(sp.com_name)}</span> <span class="w">${sp.week} this week</span></div><div class="pslot"></div><figcaption class="credit"></figcaption></figure>`;
}
