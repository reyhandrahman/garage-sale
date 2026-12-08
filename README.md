# Garage Sale

Halaman toko sederhana buat jual barang preloved (mostly pakaian). Pembeli browse, lalu langsung chat WhatsApp.
Penjual punya **Studio** dengan AI product photo: upload foto apa adanya, AI menghapus background lalu menaruh barang di
backdrop studio yang seragam (bayangan, kecerahan, ukuran, posisi otomatis + bisa diatur).

Tanpa server dan tanpa database; API key hanya perlu kalau mau foto model (Gemini, opsional). AI hapus-background jalan **di browser kamu sendiri**
(library [`@imgly/background-removal`](https://github.com/imgly/background-removal-js)); foto tidak di-upload ke mana pun.
Model AI (~40 MB) diunduh sekali saat foto pertama, berikutnya pakai cache browser.

## Foto model AI (opsional, pakai Gemini)

Selain foto studio, Studio bisa membuat **foto model** (barang dipakai model wanita/pria), **manekin tak terlihat**,
atau **flat lay**, dengan latar studio / jalanan kota / kafe / taman / kamar.

1. Buat API key di https://aistudio.google.com/apikey.
2. Studio → **Pengaturan toko** → bagian *Foto model AI (Gemini)* → tempel key → **Simpan**.
   Klik **Cek model** untuk memastikan key valid dan melihat model gambar yang tersedia.
3. Di editor barang, pilih foto → **Buat foto model (AI Gemini)** → pilih jenis/latar → **Buat foto**.
   Kalau cocok, **Tambahkan ke barang** (bisa **Jadikan sampul**).

Catatan:
- Key **hanya disimpan di browser kamu** (localStorage). Tidak masuk `catalog.json` dan tidak ikut ter-upload ke GitHub.
  Gunakan studio dari laptop sendiri; jangan isi key di komputer orang lain.
- Tiap foto yang dibuat ditagih Google sesuai tarif akun Gemini kamu.
- Default model `gemini-3.1-flash-image-preview`; bisa diganti ke `gemini-3-pro-image-preview` (lebih bagus, lebih mahal).
- AI bisa sedikit mengubah detail barang. Bandingkan warna/motif dengan foto asli sebelum dipakai; pembeli harus menerima
  barang yang sama dengan fotonya. Sebaiknya tetap sertakan minimal satu foto asli/studio.

## Jalankan di laptop

Butuh Node.js (sudah ada).

```powershell
cd D:\Users\bsi80251\garage-sale
node serve.mjs
```

- Studio penjual: http://localhost:5173/studio.html
- Toko (pratinjau dari Studio): http://localhost:5173/index.html?preview
- Toko (versi terbit, baca `catalog.json`): http://localhost:5173/

## Alur kerja

1. **Studio → Pengaturan toko**: isi nama toko, nomor WhatsApp, lokasi, info pengiriman.
2. **Studio → + Tambah barang**: upload 1–5 foto per barang (foto pertama = sampul). Tunggu AI selesai,
   pilih background (Studio, Putih polos, Pasir, Sage, Langit, Kuning, Arang, atau Foto asli), atur ukuran/posisi/kecerahan,
   lalu **Terapkan ke semua foto** biar seragam. Isi nama, harga, ukuran, kondisi, deskripsi → Simpan.
3. Klik **Lihat toko** untuk cek tampilannya.
4. Klik **Export katalog.json**, simpan/timpa `catalog.json` di folder ini.
5. Terbitkan folder ini (lihat di bawah). Tiap ada barang laku/baru: ubah status di Studio → export → upload ulang.

Data Studio tersimpan di browser yang kamu pakai (IndexedDB). Pindah laptop/browser? **Import katalog** dari `catalog.json`
(foto hasil akhir ikut, tapi foto asli untuk edit ulang tidak, jadi edit ulang cukup ganti background "Foto asli" atau upload ulang).

## Terbitkan di GitHub Pages

Semua file di folder ini siap di-upload apa adanya (root repo = root website).

1. Di GitHub: **New repository**, misal `garage-sale`, set **Public** (GitHub Pages gratis butuh repo public). Jangan centang "Add a README".
2. Di halaman repo kosong: klik **uploading an existing file**, seret **isi** folder ini (bukan folder-nya):
   `index.html`, `studio.html`, `catalog.json`, `README.md`, `serve.mjs`, `.nojekyll`, `.gitignore`, folder `css/` dan `js/`.
   File berawalan titik (`.nojekyll`, `.gitignore`) disembunyikan Windows Explorer: aktifkan *View → Show → Hidden items*.
   Kalau tetap tidak ikut, tidak apa-apa, situs tetap jalan.
3. **Commit changes**.
4. **Settings → Pages → Build and deployment**: Source *Deploy from a branch*, Branch `main` / `(root)` → **Save**.
5. Tunggu 1–2 menit. Link toko: `https://<username>.github.io/garage-sale/`.

**Update barang** (barang baru / laku): di Studio lokal ubah data → **Export katalog.json** → di repo GitHub
klik **Add file → Upload files**, upload `catalog.json` yang baru (otomatis menimpa) → Commit. Situs ter-update dalam 1–2 menit.

Catatan:
- Upload lewat web GitHub maksimal 25 MB per file. `catalog.json` berisi foto (~100 KB per foto), jadi cukup untuk ±200 foto.
- `studio.html` ikut ter-publish tapi aman: datanya hanya ada di browser kamu, orang lain melihat studio kosong.
  Studio tetap kamu pakai dari laptop (`node serve.mjs`), atau dari `https://<username>.github.io/garage-sale/studio.html`
  di browser yang sama setiap kali.
- Nomor WhatsApp kamu akan terlihat publik di situs (memang dibutuhkan untuk tombol chat).

Alternatif: **Netlify Drop** (https://app.netlify.com/drop), seret folder ini, langsung dapat link.

Pembeli di toko bisa:
- filter kategori, cari, urutkan harga, sembunyikan yang sudah laku;
- buka detail (galeri foto, ukuran, kondisi, harga coret) dan klik **Chat untuk beli** → WhatsApp terbuka dengan pesan berisi nama barang, ukuran, harga;
- **Tandai** beberapa barang lalu **Tanya via WhatsApp** sekaligus (pesan berisi daftar + total);
- share link langsung ke satu barang (`.../#p-<id>`).

## Struktur

```
index.html      halaman toko (pembeli)
studio.html     studio penjual
catalog.json    data yang dibaca toko (hasil export Studio)
css/base.css    gaya bersama
js/store.js     IndexedDB, format Rupiah, link WhatsApp
js/photo.js     AI hapus-background + komposisi foto produk 1080x1350 (4:5)
js/gemini.js    foto model AI lewat Gemini API (key milik penjual, disimpan di browser)
js/studio.js    logika Studio
js/shop.js      logika toko
serve.mjs       server lokal tanpa dependency
```

## Catatan

- Foto HEIC dari iPhone: browser selain Safari belum bisa membuka; ubah ke JPG dulu (atau set kamera iPhone ke "Most Compatible").
- `@imgly/background-removal` berlisensi AGPL — aman untuk pemakaian pribadi seperti ini.
- Kalau AI gagal (misal offline), foto asli tetap dipakai dengan perbaikan warna otomatis.
