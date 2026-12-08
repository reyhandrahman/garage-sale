// Shared data layer: IndexedDB for the seller's working copy, catalog.json for the public shop.
const DB_NAME = 'garage-sale';
const DB_VER = 1;

export const CATEGORIES = ['Atasan', 'Bawahan', 'Outer', 'Dress', 'Sepatu', 'Tas & Aksesoris', 'Lainnya'];
export const CONDITIONS = ['Baru dengan tag', 'Seperti baru', 'Baik', 'Layak pakai'];
export const STATUSES = { available: 'Tersedia', booked: 'Di-booking', sold: 'Terjual' };

export const DEFAULT_SETTINGS = {
  shopName: 'Garage Sale',
  tagline: 'Preloved pilihan, harga teman. Chat langsung buat tanya atau booking.',
  whatsapp: '',
  location: '',
  note: 'COD / ambil di tempat atau kirim via ekspedisi (ongkir ditanggung pembeli).'
};

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('products')) db.createObjectStore('products', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then(r => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
  });
}

const reqP = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });

export const listProducts = () =>
  tx('products', 'readonly', s => reqP(s.getAll())).then(a => (a || []).sort((x, y) => y.createdAt - x.createdAt));
export const saveProduct = p => tx('products', 'readwrite', s => reqP(s.put(p)));
export const deleteProduct = id => tx('products', 'readwrite', s => reqP(s.delete(id)));
export const clearProducts = () => tx('products', 'readwrite', s => reqP(s.clear()));

export async function getSettings() {
  const v = await tx('meta', 'readonly', s => reqP(s.get('settings')));
  return { ...DEFAULT_SETTINGS, ...(v || {}) };
}
export const saveSettings = v => tx('meta', 'readwrite', s => reqP(s.put(v, 'settings')));

export async function buildCatalog() {
  return { version: 1, exportedAt: new Date().toISOString(), settings: await getSettings(), products: await listProducts() };
}

export async function importCatalog(cat) {
  if (!cat || !Array.isArray(cat.products)) throw new Error('File bukan katalog yang valid');
  await clearProducts();
  for (const p of cat.products) await saveProduct(p);
  if (cat.settings) await saveSettings({ ...DEFAULT_SETTINGS, ...cat.settings });
}

// ---------- helpers ----------
export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);

export const rupiah = n =>
  'Rp' + Math.round(Number(n) || 0).toLocaleString('id-ID');

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// 0812-3456-789 / +62 812... / 62812... -> 62812...
export function normalizeWa(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (d.startsWith('0')) d = '62' + d.slice(1);
  else if (d.startsWith('8')) d = '62' + d;
  return d;
}

export function waLink(number, text) {
  const n = normalizeWa(number);
  return `https://wa.me/${n}?text=${encodeURIComponent(text)}`;
}
