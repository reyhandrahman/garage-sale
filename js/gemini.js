// Optional: AI model / lifestyle photos via the user's own Gemini API key.
// The key lives only in this browser's localStorage. It is never exported into catalog.json.
const API = 'https://generativelanguage.googleapis.com/v1beta';
const K_KEY = 'gs-gemini-key';
const K_MODEL = 'gs-gemini-model';
export const DEFAULT_MODEL = 'gemini-3.1-flash-image-preview';
export const MODEL_PRESETS = [
  ['gemini-3.1-flash-image-preview', 'Gemini 3.1 Flash Image (cepat, murah)'],
  ['gemini-3-pro-image-preview', 'Gemini 3 Pro Image (kualitas tertinggi)'],
  ['gemini-2.5-flash-image', 'Gemini 2.5 Flash Image']
];

const ls = {
  get: k => { try { return localStorage.getItem(k) || ''; } catch { return ''; } },
  set: (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} }
};
export const getKey = () => ls.get(K_KEY);
export const setKey = v => ls.set(K_KEY, (v || '').trim());
export const getModel = () => ls.get(K_MODEL) || DEFAULT_MODEL;
export const setModel = v => ls.set(K_MODEL, (v || '').trim());

export const SUBJECTS = {
  wanita: 'Model wanita',
  pria: 'Model pria',
  manekin: 'Manekin tak terlihat',
  flatlay: 'Flat lay estetik'
};
export const SCENES = {
  studio: 'Studio polos',
  kota: 'Jalanan kota',
  kafe: 'Kafe',
  taman: 'Taman / outdoor',
  kamar: 'Kamar estetik'
};
export const FRAMES = { full: 'Seluruh badan', half: 'Setengah badan' };

const SUBJECT_TXT = {
  wanita: 'a Southeast Asian (Indonesian) woman fashion model wearing exactly this item',
  pria: 'a Southeast Asian (Indonesian) man fashion model wearing exactly this item',
  manekin: 'this exact item on an invisible "ghost" mannequin: no person, no visible mannequin, the garment holds a natural 3D worn shape',
  flatlay: 'a styled top-down flat lay of this exact item, neatly arranged, with one or two small tasteful props at the edges'
};
const SCENE_TXT = {
  studio: 'clean seamless light-grey studio backdrop, soft diffused key light',
  kota: 'bright urban street in Jakarta with soft daylight and a gently blurred background',
  kafe: 'cozy minimalist cafe interior with warm natural window light, softly blurred',
  taman: 'green park outdoors in soft late-afternoon light, softly blurred background',
  kamar: 'aesthetic minimalist bedroom with warm natural light, softly blurred'
};

export function buildPrompt({ subject, scene, frame, faceCrop, extra }, product) {
  const what = [product?.brand, product?.name].filter(Boolean).join(' ') || 'clothing item';
  const person = subject === 'wanita' || subject === 'pria';
  return [
    `You are a professional fashion e-commerce photographer. The attached image shows a preloved ${product?.category || 'fashion'} item for sale: "${what}".`,
    `Create a photorealistic product photo of ${SUBJECT_TXT[subject] || SUBJECT_TXT.wanita}.`,
    'Preserve the item exactly as in the reference: same colour, fabric texture, pattern, print, logos, buttons, pockets, length and fit. Do not redesign, recolour or add details to it.',
    person ? `${frame === 'half' ? 'Half-body framing from the thighs up' : 'Full-body framing, head to toe'}, relaxed natural pose. Style the rest of the outfit with simple neutral pieces so the item for sale stays the focus.` : '',
    person && faceCrop ? 'Crop the frame just below the chin so the face is not shown.' : '',
    subject === 'flatlay' ? 'Surface: light natural linen or light wood.' : `Setting: ${SCENE_TXT[scene] || SCENE_TXT.studio}.`,
    'Vertical 4:5 composition, the whole item clearly visible and in sharp focus, realistic lighting and shadows. No text, no logos added, no watermark, no borders.',
    extra ? `Extra direction: ${extra}` : ''
  ].filter(Boolean).join('\n');
}

const toB64 = blob => new Promise((res, rej) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1]);
  r.onerror = () => rej(r.error);
  r.readAsDataURL(blob);
});

function apiError(json, status) {
  const m = json?.error?.message || `HTTP ${status}`;
  if (status === 400 && /API key/i.test(m)) return 'API key tidak valid. Cek lagi di Pengaturan toko.';
  if (status === 403) return 'API key ditolak (izin / billing). ' + m;
  if (status === 404) return `Model tidak ditemukan. Pilih model lain di Pengaturan toko. (${m})`;
  if (status === 429) return 'Kuota Gemini habis / terlalu sering. Tunggu sebentar atau cek billing.';
  return m;
}

// Returns a Blob of the generated image.
export async function generateModelPhoto(imageBlob, opts, product, signal) {
  const key = getKey();
  if (!key) throw new Error('Isi Gemini API key dulu di Pengaturan toko.');
  const body = {
    contents: [{ parts: [
      { inlineData: { mimeType: imageBlob.type || 'image/png', data: await toB64(imageBlob) } },
      { text: buildPrompt(opts, product) }
    ] }],
    generationConfig: { responseModalities: ['IMAGE'], imageConfig: { aspectRatio: '4:5' } }
  };
  const r = await fetch(`${API}/models/${encodeURIComponent(getModel())}:generateContent`, {
    method: 'POST', signal,
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify(body)
  });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw new Error(apiError(json, r.status));
  const cand = json?.candidates?.[0];
  const part = cand?.content?.parts?.find(p => p.inlineData?.data || p.inline_data?.data);
  if (!part) {
    const why = json?.promptFeedback?.blockReason || cand?.finishReason;
    const txt = cand?.content?.parts?.find(p => p.text)?.text;
    throw new Error(`Gemini tidak mengembalikan gambar${why ? ` (${why})` : ''}${txt ? `: ${txt.slice(0, 160)}` : ''}. Coba lagi atau ubah pilihan.`);
  }
  const d = part.inlineData || part.inline_data;
  const bin = atob(d.data), u8 = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  return new Blob([u8], { type: d.mimeType || d.mime_type || 'image/png' });
}

// Lists image-capable models this key can use (for the settings dropdown).
export async function listImageModels(key = getKey()) {
  const r = await fetch(`${API}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
  const json = await r.json().catch(() => null);
  if (!r.ok) throw new Error(apiError(json, r.status));
  return (json.models || [])
    .filter(m => /image/i.test(m.name) && !/imagen/i.test(m.name) && (m.supportedGenerationMethods || []).includes('generateContent'))
    .map(m => [m.name.replace(/^models\//, ''), m.displayName || m.name]);
}
