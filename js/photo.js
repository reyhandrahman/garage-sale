// AI product photo: in-browser background removal (no API key) + studio composition.
const IMGLY = 'https://cdn.jsdelivr.net/npm/@imgly/background-removal@1.7.0/+esm';
export const OUT_W = 1080;
export const OUT_H = 1350; // 4:5, standard for marketplace / Instagram

export const BACKDROPS = {
  studio: { label: 'Studio', top: '#f8f7f4', bottom: '#e6e4df' },
  putih:  { label: 'Putih polos', top: '#ffffff', bottom: '#ffffff' },
  hangat: { label: 'Pasir', top: '#f1e8dc', bottom: '#ddcdb8' },
  sage:   { label: 'Sage', top: '#e2e9de', bottom: '#cbd6c5' },
  langit: { label: 'Langit', top: '#e6eef7', bottom: '#cddaea' },
  kuning: { label: 'Kuning', top: '#fff3c2', bottom: '#ffdf7a' },
  arang:  { label: 'Arang', top: '#3a3a3c', bottom: '#1e1e20' },
  asli:   { label: 'Foto asli', top: '#000', bottom: '#000' }
};

export const DEFAULT_OPT = { bg: 'studio', scale: 0.84, offsetY: 0, bright: null, shadow: 'lembut' };

let libPromise;
function lib() {
  libPromise ||= import(IMGLY);
  return libPromise;
}

// Decode + downscale an uploaded file to a JPEG blob (max 1600px), EXIF orientation respected.
export async function prepareSource(file, max = 1600) {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close?.();
  return c.convertToBlob({ type: 'image/jpeg', quality: 0.92 });
}

// Returns a PNG blob of the product with transparent background.
export async function removeBg(srcBlob, onProgress) {
  const { removeBackground } = await lib();
  return removeBackground(srcBlob, {
    model: 'isnet_fp16',
    output: { format: 'image/png' },
    progress: (key, cur, total) => {
      if (onProgress && total) onProgress(key.startsWith('fetch') ? 'model' : 'proses', cur / total);
    }
  });
}

// Bounding box of non-transparent pixels + mean luminance of the product (for auto brightness).
export function analyse(bmp) {
  const w = Math.min(400, bmp.width), h = Math.round(bmp.height * (w / bmp.width));
  const c = new OffscreenCanvas(w, h), x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(bmp, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1, lum = 0, n = 0;
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const p = (y * w + i) * 4;
    if (d[p + 3] > 24) {
      if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y;
      lum += 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]; n++;
    }
  }
  const s = bmp.width / w;
  if (x1 < 0) return { box: { x: 0, y: 0, w: bmp.width, h: bmp.height }, lum: 0.5 };
  return {
    box: { x: x0 * s, y: y0 * s, w: (x1 - x0 + 1) * s, h: (y1 - y0 + 1) * s },
    lum: lum / n / 255
  };
}

// Gentle auto-exposure: lift a dim photo a little, but keep the real colour (dark clothes stay dark).
export function autoBright(lum) {
  if (lum <= 0) return 1;
  return Math.max(0.96, Math.min(1.18, 0.5 / lum));
}

// Draws the finished product photo onto a canvas (any size, keeps 4:5).
export function compose(canvas, src, cut, info, opt) {
  const W = canvas.width, H = canvas.height, x = canvas.getContext('2d');
  const o = { ...DEFAULT_OPT, ...opt };
  const bright = o.bright ?? autoBright(info?.lum ?? 0.5);
  const filter = `brightness(${bright}) contrast(1.06) saturate(1.06)`;
  x.save();
  x.clearRect(0, 0, W, H);

  if (o.bg === 'asli' || !cut) {
    // Cover-crop the original photo, enhanced.
    const k = Math.max(W / src.width, H / src.height) * (0.85 + o.scale * 0.18);
    const dw = src.width * k, dh = src.height * k;
    x.filter = filter;
    x.drawImage(src, (W - dw) / 2, (H - dh) / 2 - o.offsetY * H, dw, dh);
    x.restore();
    return;
  }

  const bd = BACKDROPS[o.bg] || BACKDROPS.studio;
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, bd.top); g.addColorStop(1, bd.bottom);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // soft light pool behind the product
  const r = x.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, W * 0.75);
  r.addColorStop(0, 'rgba(255,255,255,0.35)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  if (o.bg !== 'putih') { x.fillStyle = r; x.fillRect(0, 0, W, H); }

  const b = info.box;
  const k = Math.min((W * o.scale) / b.w, (H * o.scale) / b.h);
  const dw = b.w * k, dh = b.h * k;
  const dx = (W - dw) / 2;
  const dy = (H - dh) / 2 - o.offsetY * H;
  const dark = o.bg === 'arang';

  if (o.shadow === 'lantai') {
    const cy = dy + dh - dh * 0.01, rx = dw * 0.42, ry = Math.max(10, dw * 0.05);
    x.save();
    x.translate(W / 2, cy); x.scale(1, ry / rx);
    const sg = x.createRadialGradient(0, 0, 0, 0, 0, rx);
    sg.addColorStop(0, dark ? 'rgba(0,0,0,0.55)' : 'rgba(0,0,0,0.28)');
    sg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = sg; x.beginPath(); x.arc(0, 0, rx, 0, Math.PI * 2); x.fill();
    x.restore();
  }
  if (o.shadow !== 'none') {
    x.shadowColor = dark ? 'rgba(0,0,0,0.6)' : 'rgba(40,30,20,0.22)';
    x.shadowBlur = W * 0.035;
    x.shadowOffsetY = o.shadow === 'lantai' ? W * 0.006 : W * 0.018;
  }
  x.filter = filter;
  x.drawImage(cut, b.x, b.y, b.w, b.h, dx, dy, dw, dh);
  x.restore();
}

export async function renderToDataUrl(src, cut, info, opt) {
  const c = document.createElement('canvas');
  c.width = OUT_W; c.height = OUT_H;
  compose(c, src, cut, info, opt);
  return c.toDataURL('image/webp', 0.86);
}
