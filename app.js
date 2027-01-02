'use strict';
const $ = s => document.querySelector(s);
const main = $('#main');
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const num = (n, d = 0) => Number(n).toLocaleString('id-ID', { maximumFractionDigits: d });
const table = rows => '<table>' + rows.map(r => `<tr><td>${esc(r[0])}</td><td>${esc(r[1])}</td></tr>`).join('') + '</table>';
const gb = mb => mb >= 1024 ? num(mb / 1024, 1) + ' GB' : mb + ' MB';
const jam = m => m ? `${Math.floor(m / 60)} jam ${m % 60} menit` : '';
const day = s => new Date(s + 'T00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });


const fig = (title, value, unit, cls, note) => `<div class="fig"><small>${title}</small><div class="big">${value}<i>${unit}</i></div><span class="badge ${cls}">${esc(note)}</span></div>`;

// ikon tombol
const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const icons = { stop: icon('M6 6h12v12H6z'), play: icon('M7 4.500v15l12.500-7.500z'), rec: icon('M12 5a7 7 0 1 0 0 14 7 7 0 0 0 0-14z'), unduh: icon('M10.500 3h3v8.500H17l-5 5.500-5-5.500h3.500zM5 19h14v2.500H5z') };

// ---- data, hanya dibaca sekali ----
const cache = {};
function load(name, force) {
  if (force) delete cache[name];
  return cache[name] ??= fetch(name + (force ? '?refresh' : '')).then(r => r.json())
    .catch(() => ({ error: 'Aplikasi sudah tertutup. Jalankan ulang Recheck Laptop.' }))
    .then(d => { if (d.error) delete cache[name]; return d; });
}

function specRows(d) {
  const r = [['Model', d.model], ['Sistem operasi', d.os], ['Prosesor', d.cpu],
    ['Thread / clock', [d.threads && d.threads + ' thread', d.clock].filter(Boolean).join(', ')],
    ['RAM', d.ramMB ? gb(d.ramMB) : '']];
  d.gpus.forEach(g => r.push(['GPU', g.name + (g.vramMB ? `, VRAM ${gb(g.vramMB)}` : '')]));
  d.screens.forEach(s => r.push(['Layar', [s.mode, s.name].filter(Boolean).join(', ')]));
  d.disks.forEach(x => r.push([`Drive ${x.drive.replace(":", "")}`, `${num(x.totalGB)} GB, sisa ${num(x.freeGB)} GB` + (x.model ? ` (${x.model})` : '')]));
  d.audio.forEach(a => r.push(['Audio', a]));
  r.push(['BIOS', d.bios], ['DirectX', d.directx]);
  return r.filter(x => x[1]);
}

function batterySum(b) {
  const sum = k => b.packs.reduce((a, p) => a + p[k], 0);
  const design = sum('design'), full = sum('full');
  const pct = design && full ? Math.round(full / design * 100) : null;
  const grade = pct == null ? ['', 'Tidak terbaca'] : pct >= 80 ? ['ok', 'Bagus'] : pct >= 60 ? ['warn', 'Mulai aus'] : ['bad', 'Sebaiknya diganti'];
  return { design, full, pct, cls: grade[0], label: grade[1], cycles: b.packs.map(p => p.cycles).filter(Boolean).join(' / ') };
}
const unit = b => b.packs.some(p => p.relative) ? '' : ' mWh';

function batteryRows(b) {
  const s = batterySum(b);
  return [['Kapasitas sekarang', s.full ? num(s.full) + unit(b) : ''], ['Kapasitas pabrik', s.design ? num(s.design) + unit(b) : ''],
    ['Siklus pengisian', s.cycles || 'tidak dilaporkan baterai'],
    ['Perkiraan tahan', jam(b.runtimeFullMin)], ['Perkiraan saat baru', jam(b.runtimeDesignMin)],
    ...b.packs.map((p, i) => [b.packs.length > 1 ? `Baterai ${i + 1}` : 'Baterai', [p.maker, p.name, p.chemistry].filter(Boolean).join(', ') +
      (b.packs.length > 1 && p.design ? `, ${Math.round(p.full / p.design * 100)}%` : '')])].filter(r => r[1]);
}

function chart(b) {
  // Satu batang per bulan (catatan terakhir bulan itu). Kalau riwayatnya pendek, pakai catatan apa adanya.
  const months = [...new Map(b.history.map(p => [p.date.slice(0, 7), p])).values()];
  const byMonth = months.length > 2, h = (byMonth ? months : b.history).slice(-12);
  if (h.length < 2) return '';
  const max = Math.max(...h.map(p => Math.max(p.full, p.design)));
  const label = v => unit(b) ? num(v / 1000, 1) + ' Wh' : num(v);
  const name = d => new Date(d + 'T00:00').toLocaleDateString('id-ID', byMonth ? { month: 'short' } : { day: 'numeric', month: 'short' });
  return `<h2>Riwayat kapasitas</h2><p class="mut">${byMonth ? 'Kapasitas penuh tiap akhir bulan' : 'Kapasitas penuh'}, ${day(h[0].date)} sampai ${day(h.at(-1).date)}</p>
  <div class="chart"><div class="grid">${[1, .75, .5, .25, 0].map(f => `<span><b>${label(max * f)}</b></span>`).join('')}</div>
  <div class="bars">${h.map(p => `<div title="${day(p.date)}: ${label(p.full)}"><i style="height:${(p.full / max * 100).toFixed(1)}%"></i><span>${name(p.date)}</span></div>`).join('')}</div></div>`;
}

// ---- disk ----
function driveState(d) {
  if (d.failing) return { cls: 'bad', short: 'Gawat', label: 'Disk melaporkan kerusakan, segera cadangkan data' };
  const bad = d.pending || d.mediaErrors;
  if (d.life != null) {
    if (d.life <= 10) return { cls: 'bad', label: 'Umur hampir habis' };
    if (bad) return { cls: 'warn', label: 'Ada catatan error' };
    return d.life < 50 ? { cls: 'warn', label: 'Mulai aus' } : { cls: 'ok', label: 'Bagus' };
  }
  if (bad || d.reallocated) return { cls: 'warn', short: 'Waspada', label: 'Ada sektor bermasalah' };
  return d.failing === false ? { cls: 'ok', short: 'OK', label: 'Tidak ada tanda kerusakan' } : { cls: 'mut', short: '-', label: 'Tidak dilaporkan disk' };
}
const tempState = t => t == null ? { cls: 'mut', label: 'Tidak dilaporkan disk' } : t >= 70 ? { cls: 'bad', label: 'Terlalu panas' } : t >= 55 ? { cls: 'warn', label: 'Hangat' } : { cls: 'ok', label: 'Normal' };
function driveRows(d) {
  const n = (v, u = '') => v == null ? '' : num(v, 1) + u;
  return [['Jenis', [d.bus, d.kind].filter(Boolean).join(' ')], ['Ukuran', d.sizeGB ? num(d.sizeGB) + ' GB' : ''],
    ['Sisa umur', d.life != null ? d.life + '%' + (d.lifeEstimated ? ' (perkiraan dari SMART)' : '') : ''], ['Peringatan', d.alerts.join(', ')],
    ['Total ditulis', n(d.writtenTB, ' TB')], ['Total dibaca', n(d.readTB, ' TB')], ['Lama menyala', n(d.hours, ' jam')], ['Dinyalakan', n(d.cycles, ' kali')],
    ['Mati mendadak', n(d.unsafeShutdowns, ' kali')], ['Error data', n(d.mediaErrors)], ['Sektor diganti', n(d.reallocated)], ['Sektor menunggu', n(d.pending)], ['Firmware', d.firmware]].filter(r => r[1]);
}

// ---- layout keyboard: [kode, label, lebar, tinggi], angka = jarak ----
const kbPref = { os: 'win', full: true };
const optional = /^(Audio|Media|Browser|Launch|Mouse|Fn)/; // tidak dihitung karena tidak ada di semua laptop
const spk = '<path d="M4 9.5v5h3.5L12 18V6L7.5 9.5z"/>';
const mediaKeys = [
  [['AudioVolumeMute', 'Mute', spk + '<path d="m16 10 4 4m0-4-4 4"/>'], ['AudioVolumeDown', 'Volume -', spk + '<path d="M15.5 9.5a3.5 3.5 0 0 1 0 5"/>'], ['AudioVolumeUp', 'Volume +', spk + '<path d="M15.5 9.5a3.5 3.5 0 0 1 0 5M18 7a7 7 0 0 1 0 10"/>'],
    ['MediaTrackPrevious', 'Lagu sebelumnya', '<path d="M6 6v12M18 6l-9 6 9 6z"/>'], ['MediaPlayPause', 'Play / pause', '<path d="m5 6 8 6-8 6zM16 6v12M20 6v12"/>'], ['MediaStop', 'Stop', '<path d="M7 7h10v10H7z"/>'], ['MediaTrackNext', 'Lagu berikutnya', '<path d="M18 6v12M6 6l9 6-9 6z"/>']],
  [['BrowserHome', 'Browser', '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c-5 5-5 11 0 16 5-5 5-11 0-16"/>'], ['BrowserBack', 'Kembali', '<path d="M19 12H5m6-6-6 6 6 6"/>'], ['BrowserForward', 'Maju', '<path d="M5 12h14m-6-6 6 6-6 6"/>'], ['BrowserRefresh', 'Muat ulang', '<path d="M18.5 9A7 7 0 1 0 19 13M19 4v5h-5"/>'], ['BrowserSearch', 'Cari', '<circle cx="11" cy="11" r="6"/><path d="m15.5 15.5 4.5 4.5"/>'], ['BrowserFavorites', 'Favorit', '<path d="m12 4 2.4 5.2 5.6.6-4.200 3.800 1.200 5.600L12 16.300 7 19.200l1.200-5.600L4 9.800l5.600-.6z"/>']],
  [['LaunchMail', 'Email', '<path d="M4 6h16v12H4zM4 7l8 6 8-6"/>'], ['LaunchApp2', 'Kalkulator', '<path d="M6 4h12v16H6zM9 8h6M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>'], ['LaunchApp1', 'File', '<path d="M4 6h6l2 2h8v10H4z"/>']]];

// keyLayout menghasilkan posisi tombol dalam satuan lebar satu tombol.
function keyLayout(os, full) {
  const keys = [], mac = os === 'mac';
  if (mac) full = false; // layout Mac mengikuti MacBook, yang tidak punya numpad
  const row = (x, y, list) => list.forEach(k => {
    if (typeof k === 'number') { x += k; return; }
    const [code, label, w = 1, h = 1] = k;
    keys.push({ code, label, x, y, w, h }); x += w;
  });
  const col = (x, y, list) => list.forEach((k, i) => row(x, y + i, [k]));
  const abc = t => [...t].map(c => ['Key' + c, c]);
  const f = (from, to, w) => Array.from({ length: to - from + 1 }, (_, i) => ['F' + (from + i), 'F' + (from + i), w]);
  const np = t => [...t].map(c => ['Numpad' + c, c]);
  const Y = 1.15, B = Y + 4, N = 15.25, P = 16.5; // baris angka, baris bawah, kolom navigasi, kolom numpad
  const n = (win, m) => mac ? m : win;

  row(0, Y, [['Backquote', '`'], ...[...'1234567890'].map(c => ['Digit' + c, c]), ['Minus', '-'], ['Equal', '='], ['Backspace', n('Backspace', 'delete'), 2]]);
  row(0, Y + 1, [['Tab', n('Tab', 'tab'), 1.5], ...abc('QWERTYUIOP'), ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\', 1.5]]);
  row(0, Y + 2, [['CapsLock', n('Caps', 'caps lock'), 1.75], ...abc('ASDFGHJKL'), ['Semicolon', ';'], ['Quote', "'"], ['Enter', n('Enter', 'return'), 2.25]]);
  row(0, Y + 3, [['ShiftLeft', n('Shift', 'shift'), 2.25], ...abc('ZXCVBNM'), ['Comma', ','], ['Period', '.'], ['Slash', '/'], ['ShiftRight', n('Shift', 'shift'), 2.75]]);

  let width = 15;
  const arrows = () => { row(N, B, [['ArrowUp', '↑']]); row(N - 1, B + 1, [['ArrowLeft', '←'], ['ArrowDown', '↓'], ['ArrowRight', '→']]); };
  if (!mac) {
    row(0, 0, [['Escape', 'Esc'], .75, ...f(1, 4), .625, ...f(5, 8), .625, ...f(9, 12)]);
    row(0, B, [['ControlLeft', 'Ctrl', 1.25], ['MetaLeft', 'Win', 1.25], ['AltLeft', 'Alt', 1.25], ['Space', '', 7.5], ['AltRight', 'Alt', 1.25], ['ContextMenu', 'Menu', 1.25], ['ControlRight', 'Ctrl', 1.25]]);
    row(N, 0, [['PrintScreen', 'PrtSc']]);
    col(N, Y, [['PageUp', 'PgUp'], ['PageDown', 'PgDn'], ['Insert', 'Ins'], ['Delete', 'Del']]);
    arrows(); width = 17.25;
    if (!full) row(11.9, B + 1, [['Home', 'Home'], ['End', 'End']]);
  } else { // MacBook
    row(0, 0, [['Escape', 'esc', 1.5], ...f(1, 12, 1.125)]);
    row(0, B, [['Fn', 'fn'], ['ControlLeft', 'control'], ['AltLeft', 'option'], ['MetaLeft', 'command', 1.25], ['Space', '', 5.5], ['MetaRight', 'command', 1.25], ['AltRight', 'option'], ['ArrowLeft', '←'], ['ArrowUp', '↑', 1, .5], ['ArrowRight', '→']]);
    row(13, B + .5, [['ArrowDown', '↓', 1, .5]]);
  }
  if (full) {
    width = 20.5;
    row(P, 0, [['ScrollLock', 'ScrLk'], ['Pause', 'Pause'], ['Home', 'Home'], ['End', 'End']]);
    row(P, Y, [['NumLock', 'NumLk'], ['NumpadDivide', '/'], ['NumpadMultiply', '*'], ['NumpadSubtract', '-']]);
    row(P, Y + 1, [...np('789'), ['NumpadAdd', '+', 1, 2]]);
    row(P, Y + 2, np('456'));
    row(P, Y + 3, [...np('123'), ['NumpadEnter', 'Enter', 1, 2]]);
    row(P, B, [['Numpad0', '0', 2], ['NumpadDecimal', '.']]);
  }
  row(4.9, B + 1.15, [['Mouse0', 'Klik kiri', 1.9, .7], ['Mouse1', '', .4, .7], ['Mouse2', 'Klik kanan', 1.9, .7]]);
  return { keys, width, height: B + 2 };
}

// ---- halaman ----
let clean = [];
const on = (t, e, f) => { t.addEventListener(e, f); clean.push(() => t.removeEventListener(e, f)); };

// waitFor menampilkan indikator lalu mengembalikan data, atau null jika halaman sudah ditinggalkan / gagal.
async function waitFor(name, text, force) {
  const out = $('#out');
  const t0 = Date.now();
  out.innerHTML = `<div class="load"><span>${text} <span class="s"></span></span></div>`;
  const tick = setInterval(() => { const s = out.querySelector('.s'); if (s) s.textContent = Math.round((Date.now() - t0) / 1000) + ' detik'; }, 1000);
  const d = await load(name, force);
  clearInterval(tick);
  if (!out.isConnected) return null;
  if (d.error) {
    out.innerHTML = `<p class="bad">${esc(d.error)}</p><div class="btns"><button class="btn y" id="retry">Coba lagi</button></div>`;
    $('#retry').onclick = () => show(current, true);
    return null;
  }
  return d;
}
function copyButton(btn, text) {
  btn.onclick = async () => {
    const old = btn.textContent;
    try { await navigator.clipboard.writeText(text()); btn.textContent = 'Tersalin'; } catch { btn.textContent = 'Gagal menyalin'; }
    setTimeout(() => btn.textContent = old, 1500);
  };
}

const tidy = t => String(t || '').replace(/\((R|TM|C)\)/gi, '').replace(/\s+/g, ' ').trim();
function specCards(d) {
  const card = (title, lines) => lines.length ? `<div class="card"><small>${title}</small>${lines.map(([a, b]) => `<b>${esc(a)}</b>${b ? `<span>${esc(b)}</span>` : ''}`).join('')}</div>` : '';
  return '<div class="cards">' +
    card('Prosesor', d.cpu ? [[tidy(d.cpu), [d.threads && d.threads + ' thread', d.clock].filter(Boolean).join(', ')]] : []) +
    card('RAM', d.ramMB ? [[gb(d.ramMB)]] : []) +
    card('GPU', d.gpus.map(g => [tidy(g.name), g.vramMB ? `VRAM ${gb(g.vramMB)}` : ''])) +
    card('Penyimpanan', d.disks.map(x => [`${x.drive} ${num(x.totalGB)} GB`, `Sisa ${num(x.freeGB)} GB` + (x.model ? `, ${x.model}` : '')])) + '</div>';
}
// Disk tanpa data kesehatan (biasanya flashdisk) cukup ditulis satu baris.
const silent = d => d.life == null && d.temp == null && d.failing == null;
const silentRows = list => list.filter(silent).map(d => [d.name || 'Disk ' + d.index, [d.bus, d.sizeGB && num(d.sizeGB) + ' GB', 'kesehatan tidak dilaporkan'].filter(Boolean).join(', ')]);

const pages = {
  async spek(force) {
    page('Spesifikasi', 'Sumber: dxdiag', '<div id="out"></div>');
    const d = await waitFor('specs', 'dxdiag sedang membaca hardware, biasanya 5 sampai 30 detik.', force);
    if (!d) return;
    $('#out').innerHTML = specCards(d)
      + table(specRows(d).filter(r => /^(Model|Sistem|Layar|Audio|BIOS|DirectX)/.test(r[0]))) + '<div class="btns"><button class="btn y" id="cp">Salin hasil</button><button class="btn" id="rf">Baca ulang</button><a class="btn line" href="raw/dxdiag.xml" download>File dxdiag asli</a></div>';
    copyButton($('#cp'), () => specRows(d).map(r => r.join(': ')).join('\n'));
    $('#rf').onclick = () => show('spek', true);
  },

  async baterai(force) {
    page('Baterai', 'Sumber: powercfg /batteryreport', '<p id="now"></p><div id="out"></div>');
    const live = async () => {
      const p = await fetch('power').then(r => r.json()).catch(() => null), el = $('#now');
      if (p && el) el.textContent = p.percent < 0 ? '' : `Terisi ${p.percent}%, ${p.charging ? 'sedang mengisi' : p.ac ? 'charger terpasang' : 'memakai baterai'}`;
    };
    live(); const t = setInterval(live, 5000); clean.push(() => clearInterval(t));
    const b = await waitFor('battery', 'powercfg sedang membuat laporan baterai.', force);
    if (!b) return;
    if (!b.packs.length) { $('#out').innerHTML = '<p>Windows tidak menemukan baterai di perangkat ini.</p>'; return; }
    const s = batterySum(b);
    $('#out').innerHTML = `<div class="split"><div>${fig('Kesehatan', s.pct ?? '?', '%', s.cls, s.label)}<p class="mut">Kapasitas sekarang dibanding saat baru</p>${table(batteryRows(b))}</div><div>${chart(b)}</div></div>`
      + '<div class="btns"><button class="btn" id="rf">Baca ulang</button><a class="btn line" href="raw/battery.xml" download>File battery report asli</a></div>';
    $('#rf').onclick = () => show('baterai', true);
  },

  keyboard() {
    page('Keyboard', 'Tekan semua tombol satu per satu.',
      `<div class="board"><div class="seg"><button data-os="win">Windows</button><button data-os="mac">Mac</button></div>
        <div id="hist" class="hist" aria-label="Riwayat tombol"></div>
        <div class="scroll"><div id="fit"><div id="media" class="media"></div><div id="kb" class="kb"></div></div></div></div>
      <div class="info"><b id="st"></b><span class="legend"><i class="down"></i>Ditekan <i class="hit"></i>Berfungsi</span><span class="opts"><button class="btn" id="rs">Reset</button><label id="npl"><input type="checkbox" id="np"> Ada numpad</label></span></div>
      <small>Tes Fn: tahan Fn, lalu tekan tombol volume. Tombol Win dan pintasan seperti Ctrl+W tetap dijalankan oleh browser.</small>`);
    main.classList.add('typing');
    const hit = new Set(), down = new Set();
    let names = {}, most = 0;
    const paint = () => {
      const all = [...main.querySelectorAll('.k[data-k]')], must = all.filter(k => !optional.test(k.dataset.k));
      all.forEach(k => { k.classList.toggle('hit', hit.has(k.dataset.k)); k.classList.toggle('down', down.has(k.dataset.k)); });
      $('#hist').querySelectorAll('span').forEach(t => t.classList.toggle('down', down.has(t.dataset.c)));
      $('#st').textContent = `${must.filter(k => hit.has(k.dataset.k)).length} / ${must.length} tombol` + (most > 1 ? `, ${most} bersamaan` : '');
    };
    const cell = (code, body, style, title) => `<span class="k${body.length > 1 && !body.startsWith('<') ? ' word' : ''}${code === 'Fn' ? ' fn' : ''}" ${code === 'Fn' ? '' : `data-k="${code}"`} ${title ? `title="${title}"` : ''} style="${style}">${body}</span>`;
    const draw = () => {
      main.querySelectorAll('[data-os]').forEach(b => b.classList.toggle('sel', b.dataset.os === kbPref.os));
      $('#np').checked = kbPref.full; $('#npl').hidden = kbPref.os === 'mac';
      const l = keyLayout(kbPref.os, kbPref.full), pc = (v, of) => (v / of * 100).toFixed(3) + '%';
      names = { Space: 'Spasi', Mouse1: 'Klik tengah' };
      mediaKeys.flat().forEach(([c, t]) => names[c] = t);
      l.keys.forEach(k => names[k.code] ||= k.label);
      $('#media').hidden = kbPref.os === 'mac';
      $('#media').innerHTML = `<div>${cell('FnVol', 'Fn + Vol', '')}</div>` + mediaKeys.map(g => '<div>' + g.map(([code, title, d]) => cell(code, `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`, '', title)).join('') + '</div>').join('');
      $('#kb').style.cssText = `aspect-ratio:${l.width}/${l.height}`;
      $('#fit').style.maxWidth = `min(${Math.round(l.width * 64)}px, (100vh - var(--over)) * ${(l.width / l.height).toFixed(3)})`;
      $('#kb').innerHTML = l.keys.map(k => cell(k.code, esc(k.label), `left:${pc(k.x, l.width)};top:${pc(k.y, l.height)};width:calc(${pc(k.w, l.width)} - 5px);height:calc(${pc(k.h, l.height)} - 5px)`)).join('');
      paint();
    };
    const press = (c, isDown, repeat) => {
      if (isDown) down.add(c); else down.delete(c);
      most = Math.max(most, [...down].filter(x => !x.startsWith('Mouse')).length);
      if (isDown ? !repeat : !hit.has(c)) {
        const t = document.createElement('span');
        t.textContent = names[c] || c; t.dataset.c = c;
        $('#hist').prepend(t);
        if ($('#hist').children.length > 30) $('#hist').lastChild.remove();
      }
      hit.add(c);
      if (c.startsWith('AudioVolume')) hit.add('FnVol');
      paint();
    };
    const key = (e, isDown) => { e.preventDefault(); if (e.code) press(e.code, isDown, e.repeat); };
    const mouse = (e, isDown) => { if (e.button < 3) press('Mouse' + e.button, isDown); };
    on(window, 'keydown', e => key(e, true));
    on(window, 'keyup', e => key(e, false)); // PrintScreen hanya mengirim keyup
    on(window, 'mousedown', e => { if (e.button === 1) e.preventDefault(); mouse(e, true); });
    on(window, 'mouseup', e => mouse(e, false));
    on(window, 'contextmenu', e => e.preventDefault());
    on(window, 'blur', () => { down.clear(); paint(); });
    main.querySelectorAll('[data-os]').forEach(b => b.onclick = () => { b.blur(); kbPref.os = b.dataset.os; draw(); });
    $('#np').onchange = e => { e.target.blur(); kbPref.full = e.target.checked; draw(); };
    $('#rs').onclick = e => { e.target.blur(); hit.clear(); down.clear(); most = 0; $('#hist').innerHTML = ''; paint(); };
    clean.push(() => main.classList.remove('typing'));
    draw();
  },

  async ssd() {
    page('SSD dan disk', 'Dibaca langsung dari disk. Suhu diperbarui setiap 3 detik.', '<div id="out"><div class="load">Membaca disk.</div></div>');
    let failed = false;
    const read = async () => {
      const list = await fetch('drives').then(r => r.json()).catch(() => null), out = $('#out');
      if (current !== 'ssd' || !out) return;
      if (!list?.length) {
        if (failed) return; // pesan sudah tampil, biarkan tombolnya tetap bisa diklik
        failed = true;
        out.innerHTML = `<p class="bad">${list ? 'Tidak ada disk yang bisa dibaca.' : 'Disk gagal dibaca. Kalau tetap gagal, tutup lalu jalankan ulang Recheck Laptop.'}</p><div class="btns"><button class="btn y" id="retry">Coba lagi</button></div>`;
        $('#retry').onclick = () => show('ssd');
        return;
      }
      failed = false;
      const other = silentRows(list);
      out.innerHTML = list.filter(d => !silent(d)).map(d => {
        const s = driveState(d), t = tempState(d.temp);
        return `<div class="split drive"><div><h2>${esc(d.name || 'Disk ' + d.index)}</h2><div class="figs">
          ${fig('Kesehatan', d.life ?? s.short, d.life != null ? '%' : '', s.cls, s.label)}${d.temp != null ? fig('Suhu', d.temp, '°C', t.cls, t.label) : ''}</div></div>
          <div>${table(driveRows(d))}</div></div>`;
      }).join('') + (other.length ? `<h2>Disk lain</h2>${table(other)}` : '');
    };
    const t = setInterval(read, 3000); clean.push(() => clearInterval(t));
    await read();
  },

  layar() {
    page('Layar', 'Cari titik yang warnanya beda, garis, atau bayangan. Klik atau spasi untuk warna berikutnya. Keluar lewat tombol X di tengah atas atau Esc.',
      '<div class="btns"><button class="btn y arrow" id="go">Mulai</button></div>');
    $('#go').onclick = async () => {
      const go = $('#go');
      go.disabled = true;
      const shown = false;
      go.disabled = false;
      if (shown || !go.isConnected) return;
      // Cadangan kalau jendela Windows tidak bisa dibuka: layar penuh milik browser.
      const shades = ['#fff', '#000', '#f00', '#0f0', '#00f', '#808080', 'linear-gradient(90deg,#000,#fff)'];
      const d = document.createElement('div');
      let i = 0;
      d.className = 'fs'; d.style.background = shades[0];
      d.innerHTML = '<button aria-label="Keluar" title="Keluar"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19"/><path d="M5 5l14 14M19 5 5 19"/></svg></button>';
      main.append(d);
      // Kursor hilang setelah diam 2 detik supaya tidak dikira titik rusak.
      let idle;
      const close = () => { clearTimeout(idle); d.remove(); removeEventListener('keydown', key); };
      const quit = () => document.fullscreenElement ? document.exitFullscreen() : close();
      d.onmousemove = () => { d.classList.remove('idle'); clearTimeout(idle); idle = setTimeout(() => d.classList.add('idle'), 2000); };
      d.onmousemove();
      d.firstChild.onclick = e => { e.stopPropagation(); quit(); };
      const next = () => { if (++i < shades.length) d.style.background = shades[i]; else quit(); };
      const key = e => { if (e.code === 'Space' || e.code === 'ArrowRight') { e.preventDefault(); next(); } };
      d.onclick = next; addEventListener('keydown', key);
      d.onfullscreenchange = () => { if (!document.fullscreenElement) close(); };
      go.blur();
      await d.requestFullscreen?.().catch(() => {});
    };
  },

  speaker() {
    const sides = attr => `<button class="btn" ${attr} data-p="-1">Kiri</button><button class="btn" ${attr} data-p="1">Kanan</button><button class="btn" ${attr} data-p="0">Keduanya</button>`;
    page('Speaker', 'Mulai dari volume Windows yang pelan. Dengarkan apakah suara pecah atau hanya keluar di satu sisi.',
      `<div class="split"><div><h2>Musik</h2><div class="btns">${sides('data-music')}<button class="btn red stop">${icons.stop}Stop</button></div></div>
      <div><h2>Nada</h2><div class="btns">${sides('')}<button class="btn" data-p="0" data-sweep="1">Bas ke treble</button><button class="btn red stop">${icons.stop}Stop</button></div></div></div>
      <p id="msg" class="bad"></p>`);
    const ac = new AudioContext(), song = new Audio(MUSIK), songPan = ac.createStereoPanner();
    song.loop = true;
    ac.createMediaElementSource(song).connect(songPan).connect(ac.destination);
    let osc;
    const mark = btn => main.querySelectorAll('[data-p]').forEach(b => b.classList.toggle('on', b === btn));
    const stop = () => { if (osc) { osc.onended = null; osc.stop(); osc = null; } song.pause(); mark(); };
    clean.push(() => { stop(); song.removeAttribute('src'); ac.close(); });
    main.querySelectorAll('.stop').forEach(b => b.onclick = () => { stop(); song.currentTime = 0; });
    main.querySelectorAll('[data-music]').forEach(b => b.onclick = async () => {
      // Pindah sisi saat musik berjalan tidak mengulang lagu, jadi kiri dan kanan mudah dibandingkan.
      if (osc) stop();
      songPan.pan.value = +b.dataset.p;
      mark(b); $('#msg').textContent = '';
      await ac.resume();
      song.play().catch(e => { if (e.name !== 'AbortError' && current === 'speaker') { mark(); $('#msg').textContent = 'Musik tidak bisa diputar. Pakai tes nada saja.'; } });
    });
    main.querySelectorAll('[data-p]:not([data-music])').forEach(b => b.onclick = async () => {
      await ac.resume(); stop();
      const g = ac.createGain(), p = ac.createStereoPanner(), t = ac.currentTime, len = b.dataset.sweep ? 8 : 1.5;
      osc = ac.createOscillator();
      p.pan.value = +b.dataset.p;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.2, t + .03); g.gain.setValueAtTime(.2, t + len - .05); g.gain.linearRampToValueAtTime(0, t + len);
      osc.frequency.setValueAtTime(b.dataset.sweep ? 80 : 440, t);
      if (b.dataset.sweep) osc.frequency.exponentialRampToValueAtTime(12000, t + len);
      osc.onended = () => { osc = null; mark(); };
      osc.connect(g).connect(p).connect(ac.destination); osc.start(t); osc.stop(t + len);
      mark(b);
    });
  },

  mic() {
    page('Mikrofon', 'Bicaralah, bar harus bergerak. Lalu rekam dan putar hasilnya. Rekaman hilang saat halaman ditutup.', '<div id="dev"></div><div class="level" id="view"><i id="lv"></i></div><p id="msg"></p><div id="again"></div><div id="rec" hidden><div class="btns"><button class="btn y" id="go">' + icons.rec + 'Rekam</button><button class="btn red" id="stop">' + icons.stop + 'Stop</button></div><div class="btns"><button class="btn" id="play">' + icons.play + 'Putar rekaman</button></div><p class="mut" id="pos"></p></div>');
    media('audio', {}, s => {
      const ac = new AudioContext(), an = ac.createAnalyser(), buf = new Float32Array(2048);
      ac.createMediaStreamSource(s).connect(an);
      let heard = false;
      $('#msg').textContent = 'Menunggu suara.';
      const t = setInterval(() => {
        an.getFloatTimeDomainData(buf);
        const v = Math.sqrt(buf.reduce((a, x) => a + x * x, 0) / buf.length);
        $('#lv').style.width = Math.min(100, v * 500) + '%';
        if (v > .03 && !heard) { heard = true; $('#msg').textContent = 'Suara terdeteksi.'; }
      }, 50);
      // state: '' (diam), 'rekam', atau 'putar'. Stop berlaku untuk rekaman maupun pemutaran.
      const go = $('#go'), stop = $('#stop'), play = $('#play'), player = new Audio(), max = 60;
      const clock = sec => Math.floor(sec / 60) + ':' + String(Math.floor(sec % 60)).padStart(2, '0');
      let rec, url, state = '', ms = 0, last = 0, length = 0;
      const paint = () => {
        go.disabled = !!state; play.disabled = !!state || !url; stop.disabled = !state;
        $('#pos').textContent = state === 'rekam' ? `Merekam, ${clock(ms / 1000)} dari ${clock(max)}`
          : state === 'putar' ? `Memutar, ${clock(player.currentTime)} dari ${clock(length)}`
          : url ? `Rekaman siap diputar, ${clock(length)}` : `Belum ada rekaman. Maksimal ${max} detik.`;
      };
      const set = to => { state = to; last = Date.now(); paint(); };
      const tick = setInterval(() => {
        if (!state) return;
        const now = Date.now();
        if (state === 'rekam') { ms += now - last; if (ms >= max * 1000) rec.stop(); }
        last = now; paint();
      }, 200);
      go.onclick = () => {
        rec = new MediaRecorder(s); ms = 0;
        rec.ondataavailable = e => { URL.revokeObjectURL(url); url = URL.createObjectURL(e.data); };
        rec.onstop = () => { length = ms / 1000; player.src = url; set(''); };
        rec.start(); set('rekam');
      };
      play.onclick = () => { player.currentTime = 0; player.play(); set('putar'); };
      player.onended = () => set('');
      stop.onclick = () => {
        if (state === 'putar') { player.pause(); return set(''); }
        ms += Date.now() - last;
        rec.stop();
      };
      paint(); $('#rec').hidden = false;
      return () => {
        clearInterval(t); clearInterval(tick); ac.close();
        if (rec) { rec.onstop = null; if (rec.state !== 'inactive') rec.stop(); }
        player.pause(); URL.revokeObjectURL(url);
        if ($('#rec')) $('#rec').hidden = true;
      };
    });
  },

  kamera() {
    page('Kamera', 'Cek gambar, bercak di lensa, dan warnanya. Video tidak direkam.', '<div id="dev"></div><p id="msg"></p><div id="again"></div><video id="view" autoplay playsinline muted></video>');
    media('video', { width: { ideal: 1920 }, height: { ideal: 1080 } }, s => {
      const v = $('video');
      v.srcObject = s;
      v.onloadedmetadata = () => $('#msg').textContent = `${v.videoWidth} x ${v.videoHeight}, ${Math.round(s.getVideoTracks()[0].getSettings().frameRate || 0)} FPS`;
    });
  },

  jaringan() {
    page('Jaringan', 'Ukur ping, kecepatan unduh, dan unggah lewat server Cloudflare. Di internet cepat memakai kuota sampai sekitar 200 MB.',
      '<div class="figs" id="net" aria-live="off"></div><p id="msg"></p><div class="btns"><button class="btn y" id="go">Mulai tes</button></div>');
    const api = 'https://speed.cloudflare.com/__', leave = new AbortController(), go = $('#go');
    clean.push(() => leave.abort());
    const get = async (path, opt) => {
      const r = await fetch(api + path, { cache: 'no-store', ...opt });
      if (!r.ok) throw Error('HTTP ' + r.status);
      return r;
    };
    // transfer menjalankan 4 jalur sampai 8 detik atau batas kuota, lalu mengembalikan Mbps. Detik pertama (pemanasan) tidak dihitung.
    const transfer = async (stream, cap, live) => {
      const c = new AbortController(), end = () => c.abort(), t0 = performance.now();
      let total = 0, base = 0, from = t0, last = t0, err;
      const add = n => {
        total += n; last = performance.now();
        if (!base && last - t0 > 1000) { base = total; from = last; }
        if (total >= cap) end();
      };
      const mbps = () => base && last - from > 500 ? (total - base) * 8 / (last - from) / 1000 : last > t0 ? total * 8 / (last - t0) / 1000 : 0;
      leave.signal.addEventListener('abort', end);
      const limit = setTimeout(end, 8000), tick = setInterval(() => live(mbps()), 250);
      await Promise.all([1, 2, 3, 4].map(() => stream(add, c.signal).catch(e => { if (!c.signal.aborted) err = e; })));
      clearTimeout(limit); clearInterval(tick);
      if (!total) throw err || Error('tidak ada data');
      return mbps();
    };
    const download = async (add, signal) => {
      while (!signal.aborted) {
        const body = (await get('down?bytes=25000000', { signal })).body.getReader();
        for (let x; !(x = await body.read()).done;) add(x.value.length);
      }
    };
    const upload = async (add, signal) => {
      const data = new Uint8Array(4e6);
      for (let size = 1e5; !signal.aborted;) {
        const t = performance.now();
        await get('up', { method: 'POST', body: new Blob([data.subarray(0, size)]), signal });
        add(size);
        if (performance.now() - t < 400) size = Math.min(size * 2, data.length);
      }
    };
    const ping = async () => {
      const ms = [];
      for (let i = 0; i < 11; i++) {
        const t = performance.now();
        await (await get('down?bytes=0', { signal: leave.signal })).arrayBuffer();
        if (i) ms.push(performance.now() - t); // yang pertama termasuk membuka koneksi
      }
      const jitter = ms.slice(1).reduce((a, x, i) => a + Math.abs(x - ms[i]), 0) / (ms.length - 1);
      return { ping: ms.sort((a, b) => a - b)[ms.length >> 1], jitter };
    };
    const rate = (v, good, fair) => v >= good ? ['ok', 'Cepat'] : v >= fair ? ['mut', 'Cukup'] : ['warn', 'Lambat'];
    go.onclick = async () => {
      const show = { p: ['-', 'mut', 'Mengukur'], d: ['-', 'mut', 'Menunggu'], u: ['-', 'mut', 'Menunggu'] }, mb = v => num(v, v < 10 ? 1 : 0);
      const paint = () => { if (!leave.signal.aborted) $('#net').innerHTML = [['Ping', 'p', ' ms'], ['Unduh', 'd', ' Mbps'], ['Unggah', 'u', ' Mbps']].map(([t, k, unit]) => fig(t, show[k][0], unit, show[k][1], show[k][2])).join(''); };
      const speed = async (k, stream, cap, good, fair) => {
        show[k][2] = 'Mengukur'; paint();
        const v = await transfer(stream, cap, x => { show[k][0] = mb(x); paint(); });
        show[k] = [mb(v), ...rate(v, good, fair)]; paint();
      };
      go.disabled = true; $('#msg').className = ''; $('#msg').textContent = 'Sedang mengukur, sekitar 20 detik.'; paint();
      try {
        const { ping: p, jitter } = await ping();
        show.p = [num(p), ...(p < 60 ? ['ok', 'Bagus'] : p < 120 ? ['mut', 'Cukup'] : ['warn', 'Tinggi'])];
        await speed('d', download, 150e6, 25, 5);
        await speed('u', upload, 50e6, 10, 2);
        if (leave.signal.aborted) return;
        $('#msg').textContent = `Selesai. Jitter ${num(jitter, 1)} ms, makin kecil makin stabil.`;
      } catch {
        if (leave.signal.aborted) return;
        Object.values(show).forEach(x => { if (/^Me/.test(x[2])) { x[0] = '-'; x[2] = 'Gagal'; } }); paint();
        $('#msg').className = 'bad';
        $('#msg').textContent = navigator.onLine ? 'Server tes tidak bisa dihubungi. Cek internet atau coba lagi beberapa menit lagi.' : 'Laptop tidak terhubung ke internet. Sambungkan Wi-Fi atau kabel LAN dulu.';
      }
      go.disabled = false; go.textContent = 'Tes ulang';
    };
  },

};

// media membuka mic/kamera, menyediakan pilihan perangkat, dan selalu mematikannya saat halaman ditutup.
async function media(kind, want, use) {
  const msg = $('#msg');
  let off = () => {}, run = 0;
  clean.push(() => { run = -1; off(); });
  const open = async id => {
    const me = ++run;
    off(); off = () => {};
    msg.className = ''; msg.textContent = 'Menunggu izin.';
    $('#view').hidden = true; $('#again').innerHTML = '';
    try {
      if (!navigator.mediaDevices) throw { name: 'butuh alamat https' };
      const s = await navigator.mediaDevices.getUserMedia({ [kind]: { ...want, ...(id && { deviceId: { exact: id } }) } });
      const stop = () => s.getTracks().forEach(t => t.stop());
      if (run !== me) return stop();
      $('#view').hidden = false;
      const done = use(s);
      off = () => { done?.(); stop(); };
      const list = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === kind + 'input');
      if (run !== me || list.length < 2 || $('#dev select')) return;
      $('#dev').innerHTML = '<select aria-label="Pilih perangkat">' + list.map(d => `<option value="${esc(d.deviceId)}">${esc(d.label)}</option>`).join('') + '</select>';
      $('#dev select').value = s.getTracks()[0].getSettings().deviceId;
      $('#dev select').onchange = e => open(e.target.value);
    } catch (e) {
      if (run !== me) return;
      msg.className = 'bad';
      msg.textContent = { NotFoundError: 'Perangkat tidak ditemukan.', NotAllowedError: `Akses ${kind === 'video' ? 'kamera' : 'mikrofon'} ditolak. Izinkan lewat ikon di sebelah alamat situs, lalu klik Coba lagi.`, NotReadableError: 'Perangkat sedang dipakai aplikasi lain atau driver bermasalah.' }[e.name] || `Tidak bisa diakses (${e.name}).`;
      $('#again').innerHTML = '<div class="btns"><button class="btn y">Coba lagi</button></div>';
      $('#again button').onclick = () => open(id);
    }
  };
  open();
}

// ---- tema ----
const root = document.documentElement;
root.dataset.theme = localStorage.theme === 'light' ? 'light' : 'dark';
const sun = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2m0 14v2M3 12h2m14 0h2M5.6 5.6 7 7m10 10 1.4 1.4m0-12.8L17 7M7 17l-1.4 1.4"/></svg>';
const moon = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg>';
function themeButton(btn) {
  const paint = () => {
    const light = root.dataset.theme === 'light';
    btn.innerHTML = light ? moon : sun;
    btn.title = light ? 'Tema gelap' : 'Tema terang';
    btn.setAttribute('aria-label', btn.title);
  };
  btn.onclick = () => { btn.blur(); localStorage.theme = root.dataset.theme = root.dataset.theme === 'light' ? 'dark' : 'light'; paint(); };
  paint();
}

const shortModel = m => tidy(m).replace(/\b(computer|inc|corporation|corp|co|ltd)\b[.,]*/gi, '').replace(/\s+/g, ' ').trim();
// shell menggambar header dan tab yang sama di semua halaman.
function shell(body) {
  main.innerHTML = `<header><img src="logo.png" alt=""><div><small>Recheck Laptop by Teknopersen</small><b id="model"></b></div><button class="theme"></button></header>
    <nav aria-label="Menu">${[['home', 'Ringkasan'], ...tiles].map(([id, name]) => `<button data-go="${id}"${id === current ? ' aria-current="page"' : ''}>${name}</button>`).join('')}</nav><section class="view">${body}</section>`;
  main.querySelectorAll('[data-go]').forEach(b => b.onclick = () => b.dataset.go === 'home' ? home() : show(b.dataset.go));
  const nav = $('nav'), now = $('[aria-current]');
  nav.scrollLeft = now.offsetLeft - nav.offsetLeft - 60;
  themeButton($('.theme'));
  const label = $('#model');
  label.textContent = 'Membaca perangkat';
  load('specs').then(d => { if (label.isConnected) label.textContent = d.error ? 'Laptop ini' : shortModel(d.model) || 'Laptop ini'; });
}
function page(title, sub, body) { shell(`<h1>${title}</h1><p class="mut">${sub}</p>${body}`); }

let current;
function reset() { clean.forEach(f => f()); clean = []; }
function show(id, force) { reset(); current = id; pages[id](force === true); scrollTo(0, 0); }

function home() {
  reset(); current = 'home';
  shell(`<div class="split home"><div><h1>Kondisi laptop</h1><div class="figs" id="figs"><p class="mut">Membaca baterai dan disk.</p></div>
      <div class="go"><b>Cek perangkat</b><p>Keyboard, layar, speaker, mic, lalu kamera.</p><button>Mulai dari keyboard</button></div></div>
    <div class="list">${tiles.map(([id, name, info, svg]) => `<button data-row="${id}">${svg}<b>${name}</b><span><em></em><small>${info}</small></span></button>`).join('')}</div></div>`);
  $('.go button').onclick = () => show('keyboard');
  main.querySelectorAll('[data-row]').forEach(b => b.onclick = () => show(b.dataset.row));
  const list = $('.list'), set = (id, value, note) => { list.querySelector(`[data-row=${id}] em`).textContent = value; list.querySelector(`[data-row=${id}] small`).textContent = note; };
  load('specs').then(d => { if (list.isConnected && !d.error) set('spek', d.ramMB ? gb(d.ramMB) + ' RAM' : 'Siap', tidy(d.cpu)); });
  Promise.all([load('battery'), fetch('drives').then(r => r.json()).catch(() => [])]).then(([b, drives]) => {
    if (!list.isConnected) return;
    const s = b.error || !b.packs.length ? null : batterySum(b), d = drives.find(x => x.life != null) || drives.find(x => !silent(x));
    if (s?.pct != null) set('baterai', s.pct + '%', s.label);
    if (d) set('ssd', d.life != null ? d.life + '%' : driveState(d).short, d.temp != null ? d.temp + '°C' : driveState(d).label);
    $('#figs').innerHTML = (s?.pct != null ? fig('Baterai', s.pct, '%', s.cls, s.label) : '') + (d ? fig(d.kind || 'Disk', d.life ?? driveState(d).short, d.life != null ? '%' : '', driveState(d).cls, driveState(d).label) : '')
      || '<p class="mut">Baterai dan disk tidak melaporkan kesehatannya.</p>';
  });
}
