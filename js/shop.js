import { CATEGORIES, STATUSES, DEFAULT_SETTINGS, listProducts, getSettings, rupiah, esc, normalizeWa, waLink } from './store.js';

const $ = s => document.querySelector(s);
const preview = new URLSearchParams(location.search).has('preview');
const S = { settings: DEFAULT_SETTINGS, items: [], cat: 'Semua', picks: new Set(loadPicks()) };

function loadPicks() { try { return JSON.parse(localStorage.getItem('gs-picks') || '[]'); } catch { return []; } }
function savePicks() { try { localStorage.setItem('gs-picks', JSON.stringify([...S.picks])); } catch {} }

const PICK_SVG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9.2C1 8.4 3.2 5 6.6 5c2 0 3.4 1.1 4.4 2.6C12 6.1 13.4 5 15.4 5 18.8 5 21 8.4 21.5 11.8 19.5 16.4 12 21 12 21Z"/></svg>`;

async function load() {
  if (preview) {
    $('#previewBar').hidden = false;
    const [settings, products] = await Promise.all([getSettings(), listProducts()]);
    return { settings, products: products.map(({ photos, ...p }) => ({ ...p, images: (photos || []).map(x => x.out).filter(Boolean) })) };
  }
  const r = await fetch('catalog.json', { cache: 'no-cache' });
  if (!r.ok) throw new Error('catalog.json tidak ditemukan');
  return r.json();
}

function itemText(p) {
  const bits = [p.size && `ukuran ${p.size}`, p.brand].filter(Boolean).join(', ');
  return `"${p.name}"${bits ? ` (${bits})` : ''} - ${rupiah(p.price)}`;
}
const chatOne = p => waLink(S.settings.whatsapp, `Halo, saya tertarik dengan ${itemText(p)} dari ${S.settings.shopName}. Masih tersedia?`);
const chatMany = list => waLink(S.settings.whatsapp,
  `Halo, saya tertarik dengan barang-barang ini dari ${S.settings.shopName}:\n` +
  list.map((p, i) => `${i + 1}. ${itemText(p)}`).join('\n') +
  `\nTotal ${rupiah(list.reduce((a, p) => a + Number(p.price || 0), 0))}. Masih tersedia semua?`);
const hasWa = () => normalizeWa(S.settings.whatsapp).length >= 10;

function renderHeader() {
  const st = S.settings;
  document.title = st.shopName || 'Garage Sale';
  $('#shopName').textContent = st.shopName || 'Garage Sale';
  $('#tagline').textContent = st.tagline || '';
  const avail = S.items.filter(p => p.status !== 'sold').length;
  $('#meta').innerHTML = [
    `<span>${avail} barang tersedia</span>`,
    st.location ? `<span>Lokasi: ${esc(st.location)}</span>` : ''
  ].join('');
  const top = $('#chatTop');
  top.hidden = !hasWa();
  top.href = hasWa() ? waLink(st.whatsapp, `Halo, saya lihat ${st.shopName}. Mau tanya-tanya dulu.`) : '#';
  $('#foot').textContent = [st.note, hasWa() ? `WhatsApp: +${normalizeWa(st.whatsapp)}` : ''].filter(Boolean).join(' · ');
}

function renderChips() {
  const present = new Set(S.items.map(p => p.category));
  const cats = ['Semua', ...CATEGORIES.filter(c => present.has(c))];
  $('#chips').innerHTML = cats.map(c => `<button type="button" aria-pressed="${c === S.cat}" data-c="${esc(c)}">${esc(c)}</button>`).join('');
}

function visible() {
  const q = $('#q').value.trim().toLowerCase();
  const hide = $('#hideSold').checked;
  const sort = $('#sort').value;
  const rows = S.items.filter(p =>
    (S.cat === 'Semua' || p.category === S.cat) &&
    (!hide || p.status !== 'sold') &&
    (!q || `${p.name} ${p.brand} ${p.size} ${p.category} ${p.desc}`.toLowerCase().includes(q)));
  const soldLast = (a, b) => (a.status === 'sold') - (b.status === 'sold');
  rows.sort((a, b) => soldLast(a, b) ||
    (sort === 'low' ? a.price - b.price : sort === 'high' ? b.price - a.price : (b.createdAt || 0) - (a.createdAt || 0)));
  return rows;
}

function renderGrid() {
  const rows = visible();
  $('#sum').textContent = S.items.length ? `${rows.length} dari ${S.items.length} barang` : '';
  if (!S.items.length) {
    $('#grid').innerHTML = `<div class="empty" style="grid-column:1/-1"><h2>Lagi disiapkan</h2><p>Barang-barang sedang difoto. Cek lagi sebentar ya.</p></div>`;
    return;
  }
  $('#grid').innerHTML = rows.map(p => `
    <div class="card ${p.status === 'sold' ? 'sold' : ''}" data-id="${esc(p.id)}" role="button" tabindex="0" aria-label="${esc(p.name)}, ${rupiah(p.price)}">
      <div class="ph">
        <img src="${p.images?.[0] || ''}" alt="${esc(p.name)}" loading="lazy" decoding="async">
        ${p.status === 'booked' ? '<span class="pill booked flag">Di-booking</span>' : ''}
        ${p.status !== 'sold' ? `<span class="tag">${rupiah(p.price)}</span>` : ''}
      </div>
      ${p.status !== 'sold' ? `<button class="pick" type="button" data-pick aria-label="Tandai ${esc(p.name)}" aria-pressed="${S.picks.has(p.id)}">${PICK_SVG}</button>` : ''}
      <h3>${esc(p.name)}</h3>
      <div class="sub">${[p.size && `Size ${p.size}`, p.brand, p.condition].filter(Boolean).map(esc).join('<span aria-hidden="true">·</span>')}</div>
    </div>`).join('') || `<div class="empty" style="grid-column:1/-1"><h2>Nggak ketemu</h2><p>Coba kata kunci atau kategori lain.</p></div>`;
}

function renderDock() {
  const list = S.items.filter(p => S.picks.has(p.id) && p.status !== 'sold');
  $('#dock').hidden = !list.length || !hasWa();
  if (!list.length) return;
  $('#dockN').textContent = `${list.length} ditandai · ${rupiah(list.reduce((a, p) => a + Number(p.price || 0), 0))}`;
  $('#dockWa').href = chatMany(list);
}

function togglePick(id) {
  S.picks.has(id) ? S.picks.delete(id) : S.picks.add(id);
  savePicks(); renderGrid(); renderDock();
  if ($('#dlg').open) syncPickBtn(id);
}

// ---------- detail ----------
let curId = null;
function openDetail(id, push = true) {
  const p = S.items.find(x => x.id === id);
  if (!p) return;
  curId = id;
  const imgs = p.images?.length ? p.images : [''];
  $('#slides').innerHTML = imgs.map((src, i) => `<img src="${src}" alt="${esc(p.name)} foto ${i + 1}">`).join('');
  $('#dots').innerHTML = imgs.length > 1 ? imgs.map((_, i) => `<i class="${i ? '' : 'on'}"></i>`).join('') : '';
  $('#prev').hidden = $('#next').hidden = imgs.length < 2;
  $('#dFlag').innerHTML = `<span class="pill ${p.status}">${STATUSES[p.status] || 'Tersedia'}</span>`;
  $('#dName').textContent = p.name;
  $('#dPrice').innerHTML = `<span class="tag">${rupiah(p.price)}</span>${p.priceOld && p.priceOld > p.price ? `<s>${rupiah(p.priceOld)}</s>` : ''}`;
  $('#dSpecs').innerHTML = [['Ukuran', p.size], ['Merek', p.brand], ['Kondisi', p.condition], ['Kategori', p.category]]
    .filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('');
  $('#dDesc').textContent = p.desc || '';
  $('#dNote').textContent = [S.settings.location && `Lokasi: ${S.settings.location}`, S.settings.note].filter(Boolean).join(' · ');
  const wa = $('#dWa');
  const can = hasWa() && p.status !== 'sold';
  wa.hidden = !hasWa();
  wa.href = can ? chatOne(p) : '#';
  wa.textContent = p.status === 'sold' ? 'Sudah laku' : p.status === 'booked' ? 'Chat, tanya antrean' : 'Chat untuk beli';
  wa.toggleAttribute('aria-disabled', !can);
  wa.style.pointerEvents = can ? '' : 'none';
  wa.style.opacity = can ? '' : '.45';
  $('#dPick').hidden = p.status === 'sold';
  syncPickBtn(id);
  if (!$('#dlg').open) $('#dlg').showModal();
  $('#slides').scrollTo({ left: 0 });
  if (push && location.hash !== '#p-' + id) history.pushState(null, '', '#p-' + id);
}
function syncPickBtn(id) { $('#dPick').textContent = S.picks.has(id) ? 'Batal tandai' : 'Tandai'; }
function closeDetail() { if ($('#dlg').open) $('#dlg').close(); }

// ---------- events ----------
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (b) { S.cat = b.dataset.c; renderChips(); renderGrid(); } });
$('#q').addEventListener('input', renderGrid);
$('#sort').addEventListener('change', renderGrid);
$('#hideSold').addEventListener('change', renderGrid);
$('#grid').addEventListener('click', e => {
  const card = e.target.closest('.card'); if (!card) return;
  if (e.target.closest('[data-pick]')) return togglePick(card.dataset.id);
  openDetail(card.dataset.id);
});
$('#grid').addEventListener('keydown', e => {
  const card = e.target.closest('.card');
  if (card && e.target === card && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openDetail(card.dataset.id); }
});
$('#dockClear').onclick = () => { S.picks.clear(); savePicks(); renderGrid(); renderDock(); };
$('#dPick').onclick = () => togglePick(curId);
$('#dClose').onclick = closeDetail;
$('#dlg').addEventListener('click', e => { if (e.target === $('#dlg')) closeDetail(); });
$('#dlg').addEventListener('close', () => { if (location.hash.startsWith('#p-')) history.pushState(null, '', location.pathname + location.search); });
const slideBy = d => { const s = $('#slides'); s.scrollBy({ left: d * s.clientWidth, behavior: 'smooth' }); };
$('#prev').onclick = () => slideBy(-1);
$('#next').onclick = () => slideBy(1);
$('#dlg').addEventListener('keydown', e => { if (e.key === 'ArrowLeft') slideBy(-1); if (e.key === 'ArrowRight') slideBy(1); });
$('#slides').addEventListener('scroll', () => {
  const s = $('#slides'), i = Math.round(s.scrollLeft / Math.max(1, s.clientWidth));
  [...$('#dots').children].forEach((d, j) => d.classList.toggle('on', j === i));
}, { passive: true });
function fromHash() {
  const m = location.hash.match(/^#p-(.+)$/);
  if (m) openDetail(decodeURIComponent(m[1]), false); else closeDetail();
}
window.addEventListener('hashchange', fromHash);
window.addEventListener('popstate', fromHash);

// ---------- boot ----------
load().then(cat => {
  S.settings = { ...DEFAULT_SETTINGS, ...(cat.settings || {}) };
  S.items = (cat.products || []).filter(p => p && p.id && p.name);
  const ids = new Set(S.items.map(p => p.id));
  for (const id of [...S.picks]) if (!ids.has(id)) S.picks.delete(id);
  renderHeader(); renderChips(); renderGrid(); renderDock(); fromHash();
}).catch(err => {
  console.error(err);
  $('#grid').innerHTML = `<div class="empty" style="grid-column:1/-1"><h2>Katalog belum ada</h2><p>${esc(err.message)}. Penjual: export catalog.json dari Studio lalu taruh di folder ini, atau buka dengan <code>?preview</code>.</p></div>`;
});
