// Versi web: mengganti bagian yang di aplikasi Windows membaca dxdiag, powercfg, dan SSD.
// Semua data di sini berasal dari browser dan tidak dikirim ke mana pun.
tiles.splice(tiles.findIndex(t => t[0] === 'ssd'), 1);
const tile = id => tiles.find(t => t[0] === id);
tile('spek')[2] = 'GPU, RAM, layar';
tile('baterai')[2] = 'Isi dan status mengisi';

const ua = navigator.userAgent, isMac = /Macintosh/.test(ua) && navigator.maxTouchPoints < 2;
if (isMac) kbPref.os = 'mac';

async function osName() {
  const d = navigator.userAgentData, v = await d?.getHighEntropyValues(['platformVersion', 'model']).catch(() => null);
  if (d?.platform === 'Windows' && v) return [parseInt(v.platformVersion) >= 13 ? 'Windows 11' : 'Windows 10', ''];
  if (d?.platform === 'Android' && v) return ['Android ' + parseInt(v.platformVersion), v.model];
  return [/Windows/.test(ua) ? 'Windows' : isMac ? 'macOS' : /iPhone/.test(ua) ? 'iOS' : /iPad|Macintosh/.test(ua) ? 'iPadOS' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : '', ''];
}
function gpuName() {
  const gl = document.createElement('canvas').getContext('webgl'), ext = gl?.getExtension('WEBGL_debug_renderer_info');
  const raw = gl ? String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
  // Contoh: "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x000046A6) Direct3D11 vs_5_0 ps_5_0, D3D11)"
  const inner = raw.match(/^ANGLE \([^,]+, (.+?)(?:, [^,]*)?\)$/)?.[1] || raw;
  return tidy(inner.replace(/^ANGLE Metal Renderer: /, '').replace(/ \(0x[0-9a-f]+\)/i, '').replace(/ (Direct3D|OpenGL).*$|, or similar$/, ''));
}
// refreshRate mengukur jarak antar-gambar, lalu dibulatkan ke angka layar yang umum.
const refreshRate = () => new Promise(done => {
  const at = [], stop = setTimeout(() => done(0), 1500);
  const step = t => {
    if (at.push(t) < 40) return requestAnimationFrame(step);
    clearTimeout(stop);
    const gaps = at.slice(1).map((x, i) => x - at[i]).sort((a, b) => a - b), hz = 1000 / gaps[gaps.length >> 1];
    done([60, 75, 90, 100, 120, 144, 165, 180, 240, 300, 360].find(x => Math.abs(x - hz) < x * .035) || Math.round(hz));
  };
  requestAnimationFrame(step);
});

let specs;
load = (name, force) => specs = !force && specs || (async () => {
  const [[os, model], hz] = await Promise.all([osName(), refreshRate()]);
  const ratio = devicePixelRatio;
  return { os, model: model || os, threads: navigator.hardwareConcurrency, ram: navigator.deviceMemory, gpu: gpuName(), hz,
    size: `${Math.round(screen.width * ratio)} x ${Math.round(screen.height * ratio)}` };
})();
const battery = () => navigator.getBattery?.().catch(() => null) ?? Promise.resolve(null);
const charge = b => b.charging ? (b.level === 1 ? 'Charger terpasang' : 'Sedang mengisi') : 'Memakai baterai';

const offer = text => `<div class="offer"><div><h2>${text}</h2><p class="mut">Recheck 1.0 untuk Windows 10 dan 11 membaca kesehatan baterai, suhu dan kesehatan SSD, serta spesifikasi lengkap.</p></div><a class="btn green" href="Recheck-1.0.zip" download>${icons.unduh}Unduh Recheck 1.0</a></div>`;

pages.spek = async force => {
  page('Spesifikasi', 'Sebatas yang dibagikan browser.', '<div id="out"><div class="load"><span>Membaca perangkat.</span></div></div>');
  const d = await load('specs', force), out = $('#out');
  if (!out || current !== 'spek') return;
  const card = (title, value, note = '') => value ? `<div class="card"><small>${title}</small><b>${esc(value)}</b><span>${esc(note)}</span></div>` : '';
  const ram = d.ram && `Sekitar ${num(d.ram, 2)} GB`;
  out.innerHTML = '<div class="cards">' + card('GPU', d.gpu) + card('RAM', ram, 'Dibulatkan dan dibatasi browser, bisa lebih besar') +
    card('Layar', d.size, d.hz ? d.hz + ' Hz' : '') + card('Prosesor', d.threads && d.threads + ' thread', 'Tipe prosesor tidak dibagikan browser') + '</div>' +
    table([['Sistem operasi', d.os]].filter(r => r[1])) + '<div class="btns"><button class="btn y" id="cp">Salin hasil</button><button class="btn" id="rf">Baca ulang</button></div>' + offer('Perlu model dan tipe prosesor?');
  copyButton($('#cp'), () => [['Sistem operasi', d.os], ['GPU', d.gpu], ['RAM', ram], ['Layar', `${d.size}${d.hz ? `, ${d.hz} Hz` : ''}`], ['Prosesor', d.threads && d.threads + ' thread']].filter(r => r[1]).map(r => r.join(': ')).join('\n'));
  $('#rf').onclick = () => show('spek', true);
};

pages.baterai = async () => {
  page('Baterai', 'Isi baterai saat ini, diperbarui otomatis.', '<div id="out"></div>' + offer('Perlu kesehatan baterai?') +
    (isMac ? '<p class="mut">Di MacBook, kesehatan baterai ada di System Settings > Battery.</p>' : ''));
  const b = await battery(), out = $('#out');
  if (!out || current !== 'baterai') return;
  if (!b) { out.innerHTML = '<p>Browser ini tidak membagikan data baterai. Coba Chrome atau Edge.</p>'; return; }
  const paint = () => {
    const left = b.charging ? b.chargingTime : b.dischargingTime, m = Math.round(left / 60);
    out.innerHTML = `<div class="figs">${fig('Terisi', Math.round(b.level * 100), '%', b.charging ? 'ok' : 'mut', charge(b))}</div>` +
      (isFinite(left) && m ? table([[b.charging ? 'Perkiraan penuh dalam' : 'Perkiraan habis dalam', jam(m)]]) : '');
  };
  paint();
  ['levelchange', 'chargingchange', 'chargingtimechange', 'dischargingtimechange'].forEach(e => on(b, e, paint));
};

home = () => {
  reset(); current = 'home';
  shell(`<div class="split home"><div><h1>Cek laptop</h1><div class="figs" id="figs"><p class="mut">Membaca perangkat.</p></div>
      <div class="go"><b>Cek perangkat</b><p>Keyboard, layar, speaker, mic, lalu kamera.</p><button>Mulai dari keyboard</button></div>
      <p class="mut">Semua tes berjalan di browser Anda. Suara dan gambar tidak dikirim ke mana pun.</p></div>
    <div class="list">${tiles.map(([id, name, info, svg]) => `<button data-row="${id}">${svg}<b>${name}</b><span><em></em><small>${info}</small></span></button>`).join('')}</div></div>${offer('Mau cek lebih lengkap?')}`);
  $('.go button').onclick = () => show('keyboard');
  main.querySelectorAll('[data-row]').forEach(b => b.onclick = () => show(b.dataset.row));
  const list = $('.list'), set = (id, value, note) => { list.querySelector(`[data-row=${id}] em`).textContent = value; if (note) list.querySelector(`[data-row=${id}] small`).textContent = note; };
  Promise.all([load('specs'), battery()]).then(([d, b]) => {
    if (!list.isConnected) return;
    if (d.gpu) set('spek', d.os, d.gpu);
    if (b) set('baterai', Math.round(b.level * 100) + '%', charge(b));
    $('#figs').innerHTML = (b ? fig('Baterai terisi', Math.round(b.level * 100), '%', b.charging ? 'ok' : 'mut', charge(b)) : '') + (d.hz ? fig('Layar', d.hz, ' Hz', 'mut', d.size) : '');
  });
};
home();
