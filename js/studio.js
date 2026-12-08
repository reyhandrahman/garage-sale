import {
  CATEGORIES, CONDITIONS, STATUSES, listProducts, saveProduct, deleteProduct, getSettings, saveSettings,
  importCatalog, uid, rupiah, esc, normalizeWa, waLink
} from './store.js';
import { BACKDROPS, DEFAULT_OPT, prepareSource, removeBg, analyse, autoBright, compose, renderToDataUrl } from './photo.js';
import {
  getKey, setKey, getModel, setModel, MODEL_PRESETS, SUBJECTS, SCENES, FRAMES, generateModelPhoto, listImageModels
} from './gemini.js';

const $ = s => document.querySelector(s);
const state = { products: [], settings: null, draft: null, sel: 0, cache: new Map(), queue: Promise.resolve(), busy: 0 };

// ---------- small ui helpers ----------
function toast(msg, ms = 2600) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.append(t); setTimeout(() => t.remove(), ms);
}
const lastOpt = () => { try { return { ...DEFAULT_OPT, ...JSON.parse(localStorage.getItem('gs-last-opt') || '{}'), bright: null }; } catch { return { ...DEFAULT_OPT }; } };
const rememberOpt = o => { try { localStorage.setItem('gs-last-opt', JSON.stringify({ bg: o.bg, scale: o.scale, shadow: o.shadow })); } catch {} };

function fillSelect(sel, items) {
  sel.innerHTML = items.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
}
fillSelect($('[name=category]'), CATEGORIES.map(c => [c, c]));
fillSelect($('[name=condition]'), CONDITIONS.map(c => [c, c]));
fillSelect($('[name=status]'), Object.entries(STATUSES));

// ---------- views ----------
function show(view) {
  for (const v of ['list', 'editor', 'settings']) $('#view-' + v).hidden = v !== view;
  $('#tab-items').setAttribute('aria-selected', view !== 'settings');
  $('#tab-settings').setAttribute('aria-selected', view === 'settings');
  window.scrollTo({ top: 0 });
}
$('#tab-items').onclick = () => show('list');
$('#tab-settings').onclick = () => show('settings');
$('#goSettings').onclick = () => show('settings');

// ---------- list ----------
function renderList() {
  const q = $('#q').value.trim().toLowerCase();
  const all = state.products;
  const rows = all.filter(p => !q || `${p.name} ${p.brand} ${p.category} ${p.size}`.toLowerCase().includes(q));
  $('#nItems').textContent = all.length ? `(${all.length})` : '';
  const sold = all.filter(p => p.status === 'sold').length;
  $('#count').textContent = all.length ? `${all.length - sold} tersedia · ${sold} terjual` : '';
  if (!all.length) {
    $('#items').innerHTML = `<div class="empty" style="grid-column:1/-1"><h2>Belum ada barang</h2><p>Klik <b>+ Tambah barang</b>, upload fotonya, isi harga. Selesai.</p></div>`;
    return;
  }
  $('#items').innerHTML = rows.map(p => `
    <article class="item" data-id="${esc(p.id)}">
      <div class="ph" style="background-image:url('${p.photos?.[0]?.out || ''}')"></div>
      <div class="b">
        <h3>${esc(p.name)}</h3>
        <div class="row"><span class="tag">${rupiah(p.price)}</span>${p.size ? `<span class="pill">${esc(p.size)}</span>` : ''}</div>
        <div class="row">
          <select data-act="status" aria-label="Status">${Object.entries(STATUSES).map(([v, l]) => `<option value="${v}" ${p.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
          <button class="btn ghost" data-act="edit" type="button">Edit</button>
        </div>
      </div>
    </article>`).join('') || `<p class="hint">Tidak ada yang cocok.</p>`;
}
$('#q').oninput = renderList;
$('#items').addEventListener('click', e => {
  const b = e.target.closest('[data-act=edit]');
  if (b) openEditor(state.products.find(p => p.id === b.closest('.item').dataset.id));
});
$('#items').addEventListener('change', async e => {
  if (e.target.dataset.act !== 'status') return;
  const p = state.products.find(x => x.id === e.target.closest('.item').dataset.id);
  p.status = e.target.value; p.updatedAt = Date.now();
  await saveProduct(p); renderList();
  toast(`Status diubah ke "${STATUSES[p.status]}". Jangan lupa export ulang katalog.`);
});

// ---------- editor ----------
const form = $('#form');
$('#addBtn').onclick = () => openEditor(null);
$('#cancelBtn').onclick = () => { if (!state.busy || confirm('Foto masih diproses. Tetap batal?')) show('list'); };

async function bitmapsFor(ph) {
  let c = state.cache.get(ph.id);
  if (c) return c;
  c = {};
  if (ph.src) c.src = await createImageBitmap(ph.src);
  if (ph.cut) c.cut = await createImageBitmap(ph.cut);
  if (!c.src && ph.out) c.src = await createImageBitmap(await (await fetch(ph.out)).blob());
  c.info = analyse(c.cut || c.src);
  if (!c.cut) c.info.box = { x: 0, y: 0, w: c.src.width, h: c.src.height };
  state.cache.set(ph.id, c);
  return c;
}

function openEditor(p) {
  state.draft = p ? structuredClone(p) : {
    id: uid(), createdAt: Date.now(), name: '', price: '', priceOld: '', category: CATEGORIES[0],
    size: '', brand: '', condition: CONDITIONS[1], desc: '', status: 'available', photos: []
  };
  state.sel = 0;
  for (const el of form.elements) if (el.name) el.value = state.draft[el.name] ?? '';
  $('#edTitle').textContent = p ? 'Edit barang' : 'Barang baru';
  $('#delBtn').hidden = !p;
  show('editor');
  renderPhotos();
}

function renderPhotos() {
  const ph = state.draft.photos;
  $('#dropZone').hidden = ph.length > 0;
  $('#canvasBox').hidden = !ph.length;
  $('#ctl').hidden = !ph.length;
  $('#strip').innerHTML = ph.map((x, i) => `
    <button type="button" class="thumb" data-i="${i}" aria-current="${i === state.sel}" aria-label="Foto ${i + 1}" style="background-image:url('${x.out || x.preview || ''}')">
      ${x.state && x.state !== 'ok' ? `<span class="st">${esc(x.state)}</span>` : i === 0 ? '<span class="st">Sampul</span>' : ''}
    </button>`).join('') + (ph.length ? `<button type="button" class="thumb add" id="addMore" aria-label="Tambah foto">+</button>` : '');
  renderControls();
  drawSelected();
}

$('#strip').addEventListener('click', e => {
  if (e.target.closest('#addMore')) return $('#photoFile').click();
  const t = e.target.closest('.thumb');
  if (t) { state.sel = +t.dataset.i; renderPhotos(); }
});

const cur = () => state.draft?.photos[state.sel];

async function drawSelected() {
  const ph = cur(), cv = $('#cv');
  if (!ph) return;
  const busy = ph.state && ph.state !== 'ok' && ph.state !== 'gagal';
  $('#busy').hidden = !busy;
  if (busy) {
    const x = cv.getContext('2d');
    x.clearRect(0, 0, cv.width, cv.height);
    if (ph.preview) { const b = await createImageBitmap(ph.src); const k = Math.max(cv.width / b.width, cv.height / b.height); x.drawImage(b, (cv.width - b.width * k) / 2, (cv.height - b.height * k) / 2, b.width * k, b.height * k); }
    return;
  }
  const c = await bitmapsFor(ph);
  compose(cv, c.src, ph.opt.bg === 'asli' ? null : c.cut, c.info, ph.opt);
}

function renderControls() {
  const ph = cur();
  if (!ph) return;
  const o = ph.opt;
  $('#swatches').innerHTML = Object.entries(BACKDROPS).map(([k, b]) => {
    const off = k !== 'asli' && !ph.cut;
    const style = (k === 'asli' ? '' : `background:linear-gradient(${b.top},${b.bottom});`) + (off ? 'opacity:.3;cursor:not-allowed' : '');
    return `<button type="button" data-bg="${k}" title="${b.label}${off ? ' (butuh hasil AI)' : ''}" aria-label="${b.label}" aria-pressed="${o.bg === k}" class="${k === 'asli' ? 'asli' : ''}" style="${style}" ${off ? 'disabled' : ''}></button>`;
  }).join('');
  $('#rScale').value = o.scale; $('#oScale').textContent = Math.round(o.scale * 100) + '%';
  $('#rY').value = o.offsetY; $('#oY').textContent = (o.offsetY > 0 ? '↑' : o.offsetY < 0 ? '↓' : '') + Math.abs(Math.round(o.offsetY * 100));
  const c = state.cache.get(ph.id);
  const b = o.bright ?? autoBright(c?.info?.lum ?? 0.5);
  $('#rB').value = b; $('#oB').textContent = Math.round(b * 100) + '%';
  for (const btn of $('#shadowSeg').children) btn.setAttribute('aria-pressed', btn.dataset.v === o.shadow);
  $('#shadowSeg').style.opacity = o.bg === 'asli' ? .4 : 1;
}

function setOpt(patch) {
  const ph = cur(); if (!ph) return;
  Object.assign(ph.opt, patch); ph.dirty = true;
  rememberOpt(ph.opt); renderControls(); drawSelected();
}
$('#swatches').addEventListener('click', e => { const b = e.target.closest('[data-bg]'); if (b && !b.disabled) setOpt({ bg: b.dataset.bg }); });
$('#rScale').oninput = e => setOpt({ scale: +e.target.value });
$('#rY').oninput = e => setOpt({ offsetY: +e.target.value });
$('#rB').oninput = e => setOpt({ bright: +e.target.value });
$('#autoB').onclick = () => setOpt({ bright: null });
$('#shadowSeg').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b) setOpt({ shadow: b.dataset.v }); });
$('#applyAll').onclick = () => {
  const o = cur().opt;
  for (const p of state.draft.photos) if (p.cut || o.bg === 'asli') { p.opt = { ...p.opt, bg: o.bg, scale: o.scale, offsetY: o.offsetY, shadow: o.shadow }; p.dirty = true; }
  refreshThumbs(); toast('Gaya foto diterapkan ke semua foto');
};
$('#makeCover').onclick = () => {
  const ph = state.draft.photos.splice(state.sel, 1)[0];
  state.draft.photos.unshift(ph); state.sel = 0; renderPhotos();
};
$('#delPhoto').onclick = () => {
  state.draft.photos.splice(state.sel, 1);
  state.sel = Math.max(0, Math.min(state.sel, state.draft.photos.length - 1)); renderPhotos();
};

async function refreshThumbs() {
  for (const p of state.draft.photos) if (p.dirty && p.state === 'ok') await finalize(p);
  renderPhotos();
}

async function finalize(ph) {
  const c = await bitmapsFor(ph);
  ph.out = await renderToDataUrl(c.src, ph.opt.bg === 'asli' ? null : c.cut, c.info, ph.opt);
  ph.dirty = false;
}

// ---------- upload + AI ----------
$('#dropZone').onclick = () => $('#photoFile').click();
$('#dropZone').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#photoFile').click(); } };
$('#photoFile').onchange = e => { addFiles([...e.target.files]); e.target.value = ''; };
{
  const el = $('.stage');
  el.addEventListener('dragover', e => { e.preventDefault(); $('#dropZone').classList.add('over'); });
  el.addEventListener('dragleave', () => $('#dropZone').classList.remove('over'));
  el.addEventListener('drop', e => { e.preventDefault(); $('#dropZone').classList.remove('over'); addFiles([...e.dataTransfer.files]); });
}

let modelReady = false;
function setBusy(text, frac) {
  $('#busyText').textContent = text;
  $('#busyBar').style.width = Math.round((frac || 0) * 100) + '%';
}

async function addFiles(files) {
  const imgs = files.filter(f => f.type.startsWith('image/'));
  if (!imgs.length) return toast('Pilih file gambar (JPG/PNG/WebP)');
  const draft = state.draft;
  for (const f of imgs) {
    const ph = { id: uid(), src: null, cut: null, opt: lastOpt(), out: null, state: 'antri' };
    try { ph.src = await prepareSource(f); ph.preview = true; }
    catch { toast(`Gagal membuka ${f.name}. Format HEIC? Ubah ke JPG dulu.`, 4000); continue; }
    draft.photos.push(ph);
    state.queue = state.queue.then(() => processPhoto(ph, draft));
  }
  if (draft === state.draft) { state.sel = Math.max(0, draft.photos.length - imgs.length); renderPhotos(); }
}

async function processPhoto(ph, draft) {
  state.busy++;
  ph.state = 'AI…';
  if (draft === state.draft) { renderPhotos(); setBusy(modelReady ? 'Menghapus background…' : 'Menyiapkan AI…', 0); }
  try {
    ph.cut = await removeBg(ph.src, (stage, f) => {
      if (draft !== state.draft || cur() !== ph) return;
      setBusy(stage === 'model' ? `Mengunduh model AI (sekali saja)… ${Math.round(f * 100)}%` : 'Menghapus background…', f);
    });
    modelReady = true;
    ph.state = 'ok';
  } catch (err) {
    console.error(err);
    ph.state = 'ok'; ph.cut = null; ph.opt.bg = 'asli';
    toast('AI belum bisa dipakai (cek koneksi). Foto asli dipakai dengan perbaikan warna.', 4500);
  }
  ph.preview = false;
  await finalize(ph);
  state.busy--;
  if (draft === state.draft) renderPhotos();
}

form.addEventListener('submit', async e => {
  e.preventDefault();
  const d = state.draft;
  for (const el of form.elements) if (el.name) d[el.name] = el.value.trim();
  d.price = Number(d.price); d.priceOld = d.priceOld ? Number(d.priceOld) : '';
  if (!d.name) return toast('Nama barang belum diisi'), form.elements.name.focus();
  if (!(d.price >= 0) || form.elements.price.value === '') return toast('Harga belum diisi'), form.elements.price.focus();
  if (!d.photos.length) return toast('Tambahkan minimal 1 foto');
  if (state.busy) return toast('Tunggu foto selesai diproses dulu ya');
  $('#saveBtn').disabled = true;
  try {
    for (const p of d.photos) if (p.dirty || !p.out) await finalize(p);
    d.photos = d.photos.map(({ id, src, cut, opt, out }) => ({ id, src, cut, opt, out }));
    d.updatedAt = Date.now();
    await saveProduct(d);
    await reload();
    show('list'); toast('Barang tersimpan');
  } catch (err) { console.error(err); toast('Gagal menyimpan: ' + err.message, 4000); }
  $('#saveBtn').disabled = false;
});

$('#delBtn').onclick = async () => {
  if (!confirm(`Hapus "${state.draft.name || 'barang ini'}"? Tidak bisa dibatalkan.`)) return;
  await deleteProduct(state.draft.id); await reload(); show('list'); toast('Barang dihapus');
};

// ---------- settings ----------
const setForm = $('#setForm');
function renderSettings() {
  for (const el of setForm.elements) if (el.name) el.value = state.settings[el.name] ?? '';
  updateWaPreview();
  $('#waWarn').hidden = !!normalizeWa(state.settings.whatsapp);
}
function updateWaPreview() {
  const n = normalizeWa(setForm.whatsapp.value);
  $('#waPreview').textContent = n ? `Pembeli akan chat ke +${n}` : 'Format 08… atau +62… otomatis disesuaikan.';
  $('#testWa').href = n ? waLink(n, 'Tes link dari Studio Garage Sale') : '#';
}
setForm.whatsapp.oninput = updateWaPreview;
setForm.addEventListener('submit', async e => {
  e.preventDefault();
  const v = {};
  for (const el of setForm.elements) if (el.name) v[el.name] = el.value.trim();
  if (v.whatsapp && normalizeWa(v.whatsapp).length < 10) return toast('Nomor WhatsApp kelihatannya belum lengkap');
  state.settings = v; await saveSettings(v); renderSettings(); toast('Pengaturan tersimpan');
});

// ---------- import / export ----------
$('#exportBtn').onclick = async () => {
  const products = state.products.map(({ photos, ...p }) => ({ ...p, images: (photos || []).map(x => x.out).filter(Boolean) }));
  const cat = { version: 1, exportedAt: new Date().toISOString(), settings: state.settings, products };
  const blob = new Blob([JSON.stringify(cat)], { type: 'application/json' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'catalog.json' });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  if (!normalizeWa(state.settings.whatsapp)) toast('Diexport, tapi nomor WhatsApp masih kosong!', 4000);
  else toast(`${products.length} barang diexport. Taruh catalog.json di folder toko lalu upload.`, 4000);
};
$('#importBtn').onclick = () => $('#importFile').click();
$('#importFile').onchange = async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    const cat = JSON.parse(await f.text());
    if (state.products.length && !confirm(`Ganti ${state.products.length} barang di studio dengan isi file ini?`)) return;
    cat.products = (cat.products || []).map(p => ({
      ...p, photos: p.photos || (p.images || []).map(out => ({ id: uid(), src: null, cut: null, opt: { ...DEFAULT_OPT, bg: 'asli', scale: 0.83, bright: 1, shadow: 'none' }, out }))
    }));
    cat.products.forEach(p => delete p.images);
    await importCatalog(cat); state.cache.clear(); await reload(); toast(`${cat.products.length} barang diimport`);
  } catch (err) { toast('Gagal import: ' + err.message, 4000); }
};

// ---------- Gemini settings ----------
const aiForm = $('#aiForm');
function fillModels(list) {
  $('#modelList').innerHTML = list.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('');
}
function renderAiSettings() {
  aiForm.elements.key.value = getKey();
  aiForm.elements.model.value = getModel();
  const k = getKey();
  $('#keyState').textContent = k ? `Tersimpan di browser ini (…${k.slice(-4)}).` : 'Belum diisi.';
}
fillModels(MODEL_PRESETS);
renderAiSettings();
aiForm.addEventListener('submit', e => {
  e.preventDefault();
  setKey(aiForm.elements.key.value); setModel(aiForm.elements.model.value);
  renderAiSettings(); toast('Pengaturan Gemini tersimpan di browser ini');
});
$('#forgetKey').onclick = () => { setKey(''); renderAiSettings(); toast('API key dihapus dari browser ini'); };
$('#checkModels').onclick = async () => {
  const key = aiForm.elements.key.value.trim();
  if (!key) return toast('Isi API key dulu');
  $('#checkModels').disabled = true;
  try {
    const list = await listImageModels(key);
    if (!list.length) toast('Key valid, tapi tidak ada model gambar yang tersedia', 4000);
    else { fillModels(list); toast(`Key valid. ${list.length} model gambar tersedia, pilih di kolom Model.`, 4000); }
  } catch (err) { toast(err.message, 5000); }
  $('#checkModels').disabled = false;
};

// ---------- Gemini generator ----------
const ai = { subject: 'wanita', scene: 'studio', frame: 'full', blob: null, url: null, ctrl: null };
function seg(el, map, curVal, key) {
  el.innerHTML = Object.entries(map).map(([v, l]) => `<button type="button" data-v="${v}" aria-pressed="${v === curVal}">${l}</button>`).join('');
  el.onclick = e => { const b = e.target.closest('[data-v]'); if (b) { ai[key] = b.dataset.v; renderAi(); } };
}
function renderAi() {
  seg($('#aiSubject'), SUBJECTS, ai.subject, 'subject');
  seg($('#aiScene'), SCENES, ai.scene, 'scene');
  seg($('#aiFrame'), FRAMES, ai.frame, 'frame');
  const person = ai.subject === 'wanita' || ai.subject === 'pria';
  $('#aiPersonOpts').hidden = !person;
  $('#aiSceneBox').hidden = ai.subject === 'flatlay';
}
$('#aiModelBtn').onclick = () => {
  const ph = cur();
  if (!ph || (ph.state && ph.state !== 'ok')) return toast('Tunggu foto selesai diproses dulu');
  if (!getKey()) { toast('Isi Gemini API key dulu di Pengaturan toko', 4000); return; }
  ai.blob = null; $('#aiOutBox').hidden = true; $('#aiAdd').hidden = true;
  $('#aiStatus').textContent = `Model: ${getModel()}`;
  renderAi(); $('#aiDlg').showModal();
};
$('#aiClose').onclick = () => { ai.ctrl?.abort(); $('#aiDlg').close(); };
$('#aiDlg').addEventListener('close', () => { ai.ctrl?.abort(); });
$('#aiGo').onclick = async () => {
  const ph = cur(); if (!ph) return;
  const d = state.draft;
  for (const el of form.elements) if (el.name) d[el.name] = el.value.trim();
  ai.ctrl = new AbortController();
  $('#aiGo').disabled = true; $('#aiAdd').hidden = true;
  $('#aiStatus').textContent = 'Gemini sedang membuat foto… biasanya 10–40 detik.';
  try {
    // Send the clean studio-backdrop version as reference: clear garment, no clutter.
    if (ph.dirty || !ph.out) await finalize(ph);
    const input = await (await fetch(ph.out)).blob();
    const blob = await generateModelPhoto(input, {
      subject: ai.subject, scene: ai.scene, frame: ai.frame, faceCrop: $('#aiFace').checked, extra: $('#aiExtra').value.trim()
    }, d, ai.ctrl.signal);
    ai.blob = blob;
    if (ai.url) URL.revokeObjectURL(ai.url);
    ai.url = URL.createObjectURL(blob);
    $('#aiOut').src = ai.url; $('#aiOutBox').hidden = false; $('#aiAdd').hidden = false;
    $('#aiStatus').textContent = 'Jadi. Kalau kurang pas, klik "Buat foto" lagi untuk variasi lain.';
    $('#aiGo').textContent = 'Buat ulang';
  } catch (err) {
    if (err.name !== 'AbortError') { console.error(err); $('#aiStatus').textContent = 'Gagal: ' + err.message; }
  }
  $('#aiGo').disabled = false;
};
$('#aiAdd').onclick = async () => {
  if (!ai.blob) return;
  const ph = { id: uid(), src: ai.blob, cut: null, ai: true, state: 'ok', opt: { ...DEFAULT_OPT, bg: 'asli', scale: 0.83, bright: 1, shadow: 'none' }, out: null };
  await finalize(ph);
  state.draft.photos.push(ph);
  state.sel = state.draft.photos.length - 1;
  ai.blob = null; $('#aiAdd').hidden = true; $('#aiGo').textContent = 'Buat foto';
  $('#aiDlg').close(); renderPhotos();
  toast('Foto model ditambahkan. Klik "Jadikan sampul" kalau mau dipakai sebagai foto utama.', 4000);
};

async function reload() {
  state.products = await listProducts();
  state.settings = await getSettings();
  renderList(); renderSettings();
}

reload().catch(err => { console.error(err); toast('Penyimpanan browser tidak tersedia: ' + err.message, 6000); });
