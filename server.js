'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

// Muat .env sederhana (tanpa dependency). Env sistem tetap prioritas.
const envPath = path.join(__dirname, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const { createInvoicePDF } = require('./pdf');
const store = require('./store');

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, 'public');
const STATUSES = ['Pending', 'Lunas', 'Batal'];

/* ------------------------------ helpers ------------------------------ */

function sendJSON(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function fail(res, status, message) {
  sendJSON(res, status, { ok: false, error: message });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 1_000_000) {
        reject(new Error('Permintaan terlalu besar'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(new Error('Format JSON tidak valid'));
      }
    });
    req.on('error', reject);
  });
}

const str = (v) => (v === undefined || v === null ? '' : String(v).trim());
const int = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};

function validatePackage(b) {
  const name = str(b.name);
  const location = str(b.location);
  if (!name) return { error: 'Nama paket wajib diisi' };
  if (!location) return { error: 'Lokasi wajib diisi' };
  if (int(b.price) < 0) return { error: 'Harga tidak boleh negatif' };
  if (int(b.capacity) < 0) return { error: 'Kapasitas tidak boleh negatif' };
  return {
    value: {
      name,
      location,
      duration: str(b.duration),
      price: int(b.price),
      capacity: int(b.capacity),
      description: str(b.description),
      active: b.active === false || b.active === 0 || b.active === '0' ? 0 : 1,
    },
  };
}

async function validateBooking(b) {
  const customer = str(b.customer);
  if (!customer) return { error: 'Nama pelanggan wajib diisi' };
  if (!str(b.date)) return { error: 'Tanggal berangkat wajib diisi' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(str(b.date))) return { error: 'Format tanggal tidak valid' };
  const seats = int(b.seats, 0);
  if (seats < 1) return { error: 'Jumlah kursi minimal 1' };
  const status = str(b.status) || 'Pending';
  if (!STATUSES.includes(status)) return { error: 'Status tidak dikenal' };
  const source = str(b.source) || 'Online';
  if (!['Online', 'Walk-in'].includes(source)) return { error: 'Sumber booking tidak dikenal' };
  const packageId = b.package_id === '' || b.package_id === null ? null : int(b.package_id, 0) || null;
  if (packageId && !(await store.getPackage(packageId))) return { error: 'Paket tidak ditemukan' };
  return {
    value: {
      customer,
      phone: str(b.phone),
      package_id: packageId,
      date: str(b.date),
      seats,
      status,
      source,
      note: str(b.note),
    },
  };
}

/* ------------------------------ API ------------------------------ */

async function handleAPI(req, res, url, body) {
  const parts = url.pathname.split('/').filter(Boolean);
  const resource = parts[1];
  const id = parts[2] ? int(parts[2], 0) : null;
  const method = req.method;

  if (resource === 'meta' && method === 'GET') {
    return sendJSON(res, 200, { ok: true, mode: store.mode });
  }

  if (resource === 'summary' && method === 'GET') {
    const data = await store.getSummary();
    return sendJSON(res, 200, { ok: true, ...data });
  }

  if (resource === 'packages') {
    if (method === 'GET') return sendJSON(res, 200, { ok: true, packages: await store.listPackages() });

    if (method === 'POST') {
      const { error, value } = validatePackage(body);
      if (error) return fail(res, 400, error);
      return sendJSON(res, 201, { ok: true, package: await store.createPackage(value) });
    }

    if (method === 'PUT' && id) {
      if (!(await store.getPackage(id))) return fail(res, 404, 'Paket tidak ditemukan');
      const { error, value } = validatePackage(body);
      if (error) return fail(res, 400, error);
      return sendJSON(res, 200, { ok: true, package: await store.updatePackage(id, value) });
    }

    if (method === 'DELETE' && id) {
      if (!(await store.deletePackage(id))) return fail(res, 404, 'Paket tidak ditemukan');
      return sendJSON(res, 200, { ok: true });
    }
  }

  if (resource === 'bookings') {
    if (method === 'GET' && id && parts[3] === 'pdf') {
      const row = await store.getBooking(id);
      if (!row) return fail(res, 404, 'Booking tidak ditemukan');
      const pdf = createInvoicePDF(row);
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="invoice-${id}.pdf"`,
        'Content-Length': pdf.length,
        'Cache-Control': 'no-store',
      });
      return res.end(pdf);
    }

    if (method === 'GET') {
      const rows = await store.listBookings({
        search: str(url.searchParams.get('search')),
        status: str(url.searchParams.get('status')) || 'Semua',
        packageId: int(url.searchParams.get('packageId'), 0),
      });
      return sendJSON(res, 200, { ok: true, bookings: rows });
    }

    if (method === 'POST') {
      const { error, value } = await validateBooking(body);
      if (error) return fail(res, 400, error);
      return sendJSON(res, 201, { ok: true, booking: await store.createBooking(value) });
    }

    if (method === 'PUT' && id) {
      if (!(await store.getBooking(id))) return fail(res, 404, 'Booking tidak ditemukan');
      const { error, value } = await validateBooking(body);
      if (error) return fail(res, 400, error);
      return sendJSON(res, 200, { ok: true, booking: await store.updateBooking(id, value) });
    }

    if (method === 'DELETE' && id) {
      if (!(await store.deleteBooking(id))) return fail(res, 404, 'Booking tidak ditemukan');
      return sendJSON(res, 200, { ok: true });
    }
  }

  if (resource === 'export' && method === 'GET') {
    const rows = await store.exportBookings();
    const cell = (v) => `"${String(v ?? '').replaceAll('"', '""')}"`;
    const lines = [
      ['ID', 'Nama Pelanggan', 'No HP', 'Paket', 'Tanggal Berangkat', 'Kursi', 'Status', 'Sumber', 'Catatan', 'Dibuat'].map(cell).join(','),
      ...rows.map((r) => [r.id, r.customer, r.phone, r.package_name, r.date, r.seats, r.status, r.source, r.note, r.created_at].map(cell).join(',')),
    ];
    const bodyCsv = '\uFEFF' + lines.join('\r\n');
    res.writeHead(200, {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="octopus-travel-bookings.csv"',
    });
    return res.end(bodyCsv);
  }

  return fail(res, 404, 'Endpoint tidak ditemukan');
}

/* --------------------------- static files --------------------------- */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
};

function serveStatic(res, pathname) {
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const filePath = path.resolve(PUBLIC_DIR, relative);
  if (!filePath.startsWith(PUBLIC_DIR + path.sep) && filePath !== path.join(PUBLIC_DIR, 'index.html')) {
    return fail(res, 403, 'Akses ditolak');
  }
  fs.readFile(filePath, (err, data) => {
    if (err) return fail(res, 404, 'File tidak ditemukan');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(filePath).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
}

/* ------------------------------ server ------------------------------ */

function unauthorized(res) {
  res.writeHead(401, {
    'Content-Type': 'application/json; charset=utf-8',
    'WWW-Authenticate': 'Basic realm="Octopus Travel Agency", charset="UTF-8"',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify({ ok: false, error: 'Autentikasi diperlukan' }));
}

function checkBasicAuth(req) {
  const password = process.env.APP_PASSWORD;
  if (!password) return true; // tidak aktif kalau belum diset
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return false;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const provided = decoded.includes(':') ? decoded.slice(decoded.indexOf(':') + 1) : decoded;
  return provided === password;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    // /api/meta dipakai health check hosting; jangan dikunci Basic Auth.
    const publicPath = url.pathname === '/api/meta';
    if (!publicPath && !checkBasicAuth(req)) return unauthorized(res);
    if (url.pathname.startsWith('/api/')) {
      const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : {};
      return await handleAPI(req, res, url, body);
    }
    return serveStatic(res, url.pathname);
  } catch (err) {
    console.error('[error]', err);
    if (!res.headersSent) return fail(res, err.status || 500, err.message || 'Kesalahan server');
    res.end();
  }
});

server.listen(PORT, () => {
  console.log(`🐙 Octopus Travel Agency berjalan di http://localhost:${PORT}`);
  console.log(`   Database: ${store.mode === 'supabase' ? 'Supabase (' + process.env.SUPABASE_URL + ')' : 'SQLite lokal (data/octopus-travel.db)'}`);
  console.log(`   Akses: ${process.env.APP_PASSWORD ? 'dilindungi kata sandi (Basic Auth)' : 'tanpa kata sandi'}`);
});
