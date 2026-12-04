# 🐙 Octopus Travel Agency

Aplikasi manajemen usaha travel berbasis web. **Tanpa dependency npm** — hanya Node.js bawaan (`node:http`, `node:sqlite`, `fetch`). Backend bisa memakai **SQLite lokal** atau **Supabase** sebagai database utama.

## Menjalankan

Butuh Node.js **v22.5+** (direkomendasikan v24).

```bash
cd D:\octopus-travel-agency
npm start
```

Buka http://localhost:3000

Mode development (auto-restart saat file berubah):

```bash
npm run dev
```

## Fitur

| Menu | Isi |
|---|---|
| Dashboard | Total booking, kursi terjual, pendapatan, paket aktif, grafik pendapatan 6 bulan, paket terlaris, jadwal berangkat |
| Booking | Tambah/ubah/hapus booking, cari, filter status & paket, status Pending/Lunas/Batal, sumber Online/Walk-in |
| Pengingat | Halaman khusus: walk-in hari ini, keberangkatan ≤30 hari dengan badge H-30…H-0, dan booking bulan ini (termasuk yang dipesan bulan lalu) |
| Invoice PDF | Buat bukti transaksi PDF per booking, lalu **Bagikan** (HP) atau **Unduh** (PC) untuk dikirim ke tamu |
| Paket Wisata | Tambah/ubah/hapus paket, harga, kapasitas, aktif/nonaktif, progress okupansi |
| Laporan | Rekap per paket + export CSV (siap dibuka di Excel) |

## Data

Aplikasi otomatis memilih backend saat start:

- **Tanpa `.env`** → SQLite lokal di `data/octopus-travel.db` (mode default, offline).
- **Ada `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` di `.env`** → Supabase sebagai database utama (bisa dibuka dari banyak device).

Cek aktifnya lewat `GET http://localhost:3000/api/meta` → `{"mode":"supabase"}` atau `{"mode":"sqlite"}`. Log saat start juga menampilkan mode yang dipakai.

Hapus folder `data/` untuk mengulang SQLite dari awal.

## Terhubung ke Supabase (langkah lengkap)

### 1. Buat project
1. Buka https://supabase.com → **New project**
2. Isi nama project (misal `octopus-travel`), password database, pilih region **Singapore** (terdekat dari Indonesia), lalu **Create new project**
3. Tunggu sampai status project menjadi **Active**

### 2. Buat tabel
1. Di dashboard Supabase, buka **SQL Editor** → **New query**
2. Salin seluruh isi file [`supabase-schema.sql`](supabase-schema.sql) ke editor
3. Klik **Run** → harus muncul `Success. No rows returned`

Tabel yang dibuat: `packages` dan `bookings`, lengkap dengan index dan 4 paket contoh.

### 3. Ambil URL & key
**Project Settings → API**, salin:
- **Project URL** → `https://xxxx.supabase.co`
- **service_role (secret)** → key panjang yang disembunyikan (klik *Reveal*)

> ⚠️ `service_role` hanya boleh di server (file `.env`). Jangan pernah taruh di frontend / GitHub.

### 4. Isi file `.env`
```bash
copy .env.example .env
```
Lalu edit:
```env
PORT=3000
SUPABASE_URL=https://xxxx.supabase.co
SUPABASE_SERVICE_ROLE_KEY=eyJhbGciOi...
```
File `.env` sudah masuk `.gitignore`, jadi tidak akan ter-commit.

### 5. Restart aplikasi
```bash
npm start
```
Log harus bertuliskan:
```
Database: Supabase (https://xxxx.supabase.co)
```
Buka `http://localhost:3000/api/meta` untuk memastikan `mode: "supabase"`.

### 6. Pindahkan data lokal (opsional)
Kalau Anda sudah punya booking di SQLite dan mau dibawa ke Supabase:
```bash
npm run migrate:supabase
```
Script ini **upsert** berdasarkan `id`, jadi aman dijalankan ulang. Setelah itu restart server.

### Catatan keamanan Supabase
- Karena memakai `service_role`, aturan **RLS dilewati** oleh server — cocok untuk aplikasi internal yang berjalan di komputer/HP tim.
- Jangan expose service key lewat browser. Frontend tetap hanya memanggil `/api/...` milik aplikasi.
- Kalau nanti mau akses langsung dari browser, gunakan **anon key** + buat policy RLS di Supabase.
- Supabase free tier sudah cukup untuk ribuan booking; kuota bisa dilihat di **Settings → Usage**.

## API

| Method | Endpoint | Keterangan |
|---|---|---|
| GET | `/api/meta` | Cek backend aktif (`sqlite` / `supabase`) |
| GET | `/api/summary` | Statistik & grafik |
| GET/POST | `/api/packages` | Daftar / tambah paket |
| PUT/DELETE | `/api/packages/:id` | Ubah / hapus paket |
| GET/POST | `/api/bookings` | Daftar / tambah booking (query: `search`, `status`, `packageId`) |
| PUT/DELETE | `/api/bookings/:id` | Ubah / hapus booking |
| GET | `/api/export` | Export booking ke CSV |
| GET | `/api/bookings/:id/pdf` | Invoice PDF untuk satu booking |

Contoh tambah booking:

```bash
curl -X POST http://localhost:3000/api/bookings ^
  -H "Content-Type: application/json" ^
  -d "{\"customer\":\"Andi\",\"phone\":\"08123456789\",\"package_id\":1,\"date\":\"2026-12-10\",\"seats\":2,\"status\":\"Lunas\"}"
```

## Deploy online (Render / Railway)

Aplikasi ini sudah disiapkan untuk deploy berbasis Docker:

- `Dockerfile` — image Node 24 alpine, tanpa dependency npm
- `render.yaml` — konfigurasi Render Web Service (health check `/api/meta`)
- `railway.json` — konfigurasi Railway
- `.dockerignore` — menjaga `.env`, `data/`, dan `.git/` tidak ikut ter-upload

### Langkah
1. **Inisialisasi git & push ke GitHub**
   ```bash
   cd D:\octopus-travel-agency
   git init
   git add .
   git commit -m "Octopus Travel Agency"
   git remote add origin https://github.com/USERNAME/octopus-travel-agency.git
   git push -u origin main
   ```
   Pastikan `.env` **tidak ikut ter-commit** (sudah ada di `.gitignore`).

2. **Render**: https://dashboard.render.com → **New** → **Web Service** → pilih repo GitHub → Runtime **Docker** → **Create Web Service**.
   - Atau otomatis: **New** → **Blueprint** → pilih `render.yaml`.

3. **Environment Variables** di dashboard Render/Railway:
   ```env
   SUPABASE_URL=https://xxxx.supabase.co
   SUPABASE_SERVICE_ROLE_KEY=...
   APP_PASSWORD=passwordkuatyangAndapilih
   PORT=3000
   ```
   `APP_PASSWORD` mengaktifkan **Basic Auth** — browser akan meminta kata sandi sebelum membuka aplikasi. **Wajib dipasang sebelum aplikasi bisa diakses publik**, karena endpoint CRUD terbuka tanpa itu.

4. Setelah deploy selesai, buka URL yang diberikan (misal `https://octopus-travel-agency.onrender.com`), masukkan kata sandi, lalu cek `/api/meta` → `mode: "supabase"`.

Catatan Render free tier: aplikasi bisa **sleep** setelah ±15 menit tidak dipakai dan bangun lagi saat ada akses (nunggu beberapa detik). Railway/VPS tidak punya sleep seperti itu.

## Akses online tanpa kartu (Tailscale Funnel)

Untuk URL yang lebih rapi dan stabil tanpa kartu, aplikasi memakai **Tailscale Funnel**:

- URL contoh: `https://octopus-travel.<tailnet>.ts.net`
- Server dijalankan otomatis oleh **Windows Scheduled Task** bernama `Octopus Travel Agency` saat login.
- Funnel Tailscale diarahkan ke `http://localhost:3000`.
- Login aplikasi tetap memakai `APP_PASSWORD` dari `.env`.

Perintah manual untuk memastikan semuanya aktif:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-tailscale.ps1
```

atau klik dua kali `start-tailscale.cmd`. Skrip ini memastikan server + Funnel berjalan, lalu menampilkan URL publiknya.

Catatan:
- Komputer harus tetap menyala dan Tailscale harus berjalan.
- URL stabil selama nama perangkat/tailnet tidak diubah.
- Kalau perangkat ini juga mengekspos layanan lain, port 443 dipakai Octopus dan port 8443 bisa dipakai layanan lain.

### Alternatif: Cloudflare quick tunnel

Kalau Tailscale tidak bisa dipakai, jalankan `start-public.cmd`. URL `https://xxxx.trycloudflare.com` bersifat acak dan berubah setiap restart, tetapi tidak perlu akun maupun kartu.

## Catatan

- Pendapatan hanya dihitung dari booking berstatus **Lunas**.
- Booking **Batal** tetap tersimpan tapi tidak masuk statistik penjualan.
- Menu samping bisa **digeser**: tombol ☰ mengubah sidebar menjadi rail ikon (desktop, tersimpan di browser) atau membuka drawer geser dari kiri (HP/tablet). Penanda menu aktif ikut bergeser dengan animasi, dan perpindahan halaman menggunakan transisi geser.
- Halaman **Pengingat** membaca data booking secara live. Booking yang dibuat bulan lalu dan berangkat di bulan berjalan ditandai `📌 booking bulan lalu`.
- PDF memakai font standar Helvetica (tanpa font khusus), jadi ringan dan langsung terbuka di pembaca PDF mana pun.
- Tombol **Bagikan** memakai Web Share API (Chrome/Edge Android, Safari iOS). Di desktop, tombol **Unduh** yang dipakai lalu lampirkan manual.
- Aplikasi dilindungi **Basic Auth** jika `APP_PASSWORD` diisi di `.env`. Tanpa `APP_PASSWORD`, aplikasi terbuka tanpa login — jangan dipakai untuk akses publik.
