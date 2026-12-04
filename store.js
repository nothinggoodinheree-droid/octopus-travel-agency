'use strict';

const fs = require('node:fs');
const path = require('node:path');

const isServerless = Boolean(process.env.VERCEL);
const hasSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);

/* ============================= Supabase ============================= */

function createSupabaseStore() {
  const base = process.env.SUPABASE_URL.replace(/\/$/, '');
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  async function sb(pathname, { method = 'GET', body, prefer, query = '' } = {}) {
    const url = `${base}/rest/v1/${pathname}${query}`;
    const res = await fetch(url, {
      method,
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(prefer ? { Prefer: prefer } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

    const text = await res.text();
    let data = null;
    if (text) {
      try { data = JSON.parse(text); } catch { data = text; }
    }
    if (!res.ok) {
      const msg = data?.message || data?.hint || data?.details || `Supabase error ${res.status}`;
      const err = new Error(msg);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  const packFields = 'id,name,location,duration,price,capacity,description,active,created_at';
  const bookSelect = 'id,customer,phone,package_id,date,seats,status,source,note,created_at,package:packages(name,location,price,duration)';

  function mapBooking(row) {
    if (!row) return row;
    const p = row.package || null;
    return {
      id: row.id,
      customer: row.customer,
      phone: row.phone || '',
      package_id: row.package_id,
      date: row.date,
      seats: row.seats,
      status: row.status,
      source: row.source || 'Online',
      note: row.note || '',
      created_at: row.created_at,
      package_name: p?.name || null,
      package_location: p?.location || null,
      package_price: p?.price ?? null,
      package_duration: p?.duration || null,
    };
  }

  function mapPackage(row) {
    return { ...row, active: row.active ? 1 : 0 };
  }

  // Id migrasi eksplisit tidak menaikkan sequence identity, jadi tentukan id berikutnya sendiri.
  async function nextId(table) {
    const rows = await sb(`${table}?select=id&order=id.desc&limit=1`);
    return rows[0] ? Number(rows[0].id) + 1 : 1;
  }

  return {
    mode: 'supabase',

    async getSummary() {
      const [pkgs, bookings] = await Promise.all([
        sb(`packages?select=id,active`),
        sb(`bookings?select=id,date,seats,status,package_id,package:packages(price,name)`),
      ]);
      const active = bookings.filter((b) => b.status !== 'Batal');
      const lunas = bookings.filter((b) => b.status === 'Lunas');
      const totalBookings = bookings.length;
      const seatsSold = active.reduce((n, b) => n + b.seats, 0);
      const revenue = lunas.reduce((n, b) => n + b.seats * Number(b.package?.price || 0), 0);
      const cancelled = bookings.filter((b) => b.status === 'Batal').length;
      const activePackages = pkgs.filter((p) => p.active).length;

      const byPkg = new Map();
      for (const b of active) {
        const key = b.package_id ?? '__none';
        const cur = byPkg.get(key) || { name: b.package?.name || 'Tanpa paket', seats: 0, bookings: 0, revenue: 0 };
        cur.seats += b.seats;
        cur.bookings += 1;
        byPkg.set(key, cur);
      }
      for (const b of lunas) {
        const key = b.package_id ?? '__none';
        const cur = byPkg.get(key);
        if (cur) cur.revenue += b.seats * Number(b.package?.price || 0);
      }
      const topPackages = [...byPkg.values()].sort((a, b) => b.seats - a.seats).slice(0, 5);

      const now = new Date();
      const months = [];
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        months.push({ key, label: new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(d) });
      }
      const monthly = months.map((m) => {
        const rows = bookings.filter((b) => (b.date || '').slice(0, 7) === m.key);
        return {
          month: m.key,
          label: m.label,
          revenue: rows.filter((b) => b.status === 'Lunas').reduce((n, b) => n + b.seats * Number(b.package?.price || 0), 0),
          bookings: rows.length,
        };
      });

      const today = new Date().toISOString().slice(0, 10);
      const upcoming = active
        .filter((b) => b.date >= today)
        .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id)
        .slice(0, 5)
        .map((b) => ({ id: b.id, customer: b.customer, date: b.date, seats: b.seats, status: b.status, package_name: b.package?.name || 'Tanpa paket' }));

      return { summary: { totalBookings, seatsSold, revenue, cancelled, activePackages }, topPackages, monthly, upcoming };
    },

    async listPackages() {
      const [pkgs, bookings] = await Promise.all([
        sb(`packages?select=${packFields}&order=active.desc,id.desc`),
        sb('bookings?select=package_id,seats,status'),
      ]);
      return pkgs.map((p) => {
        const related = bookings.filter((b) => b.package_id === p.id && b.status !== 'Batal');
        return { ...mapPackage(p), booking_count: related.length, seats_booked: related.reduce((n, b) => n + b.seats, 0) };
      });
    },

    async createPackage(data) {
      const rows = await sb('packages', { method: 'POST', prefer: 'return=representation', body: { id: await nextId('packages'), ...data, active: Boolean(data.active) } });
      return mapPackage(rows[0]);
    },

    async updatePackage(id, data) {
      const rows = await sb(`packages?id=eq.${id}`, { method: 'PATCH', prefer: 'return=representation', body: { ...data, active: Boolean(data.active) } });
      return rows[0] ? mapPackage(rows[0]) : null;
    },

    async deletePackage(id) {
      const rows = await sb(`packages?id=eq.${id}`, { method: 'DELETE', prefer: 'return=representation' });
      return rows.length > 0;
    },

    async getPackage(id) {
      const rows = await sb(`packages?select=${packFields}&id=eq.${id}&limit=1`);
      return rows[0] ? mapPackage(rows[0]) : null;
    },

    async listBookings({ search, status, packageId }) {
      let q = `bookings?select=${bookSelect}&order=date.desc,id.desc`;
      if (status && status !== 'Semua') q += `&status=eq.${encodeURIComponent(status)}`;
      if (packageId) q += `&package_id=eq.${packageId}`;
      let rows = (await sb(q)).map(mapBooking);
      if (search) {
        const s = search.toLowerCase();
        rows = rows.filter((b) => `${b.customer} ${b.phone} ${b.package_name || ''} ${b.note || ''}`.toLowerCase().includes(s));
      }
      return rows;
    },

    async getBooking(id) {
      const rows = await sb(`bookings?select=${bookSelect}&id=eq.${id}&limit=1`);
      return rows[0] ? mapBooking(rows[0]) : null;
    },

    async createBooking(data) {
      const rows = await sb('bookings', { method: 'POST', prefer: 'return=representation', body: { id: await nextId('bookings'), ...data } });
      return this.getBooking(rows[0].id);
    },

    async updateBooking(id, data) {
      const rows = await sb(`bookings?id=eq.${id}`, { method: 'PATCH', prefer: 'return=representation', body: data });
      if (!rows[0]) return null;
      return this.getBooking(id);
    },

    async deleteBooking(id) {
      const rows = await sb(`bookings?id=eq.${id}`, { method: 'DELETE', prefer: 'return=representation' });
      return rows.length > 0;
    },

    async exportBookings() {
      const rows = await sb(`bookings?select=${bookSelect}&order=date.desc,id.desc`);
      return rows.map(mapBooking);
    },
  };
}

/* ============================== SQLite ============================== */

function createSqliteStore() {
  const { DatabaseSync } = require('node:sqlite');
  const DATA_DIR = path.join(__dirname, 'data');
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, 'octopus-travel.db'));

  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL, location TEXT NOT NULL, duration TEXT NOT NULL DEFAULT '',
      price INTEGER NOT NULL DEFAULT 0, capacity INTEGER NOT NULL DEFAULT 0,
      description TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS bookings (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '',
      package_id INTEGER REFERENCES packages(id) ON DELETE SET NULL,
      date TEXT NOT NULL, seats INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL DEFAULT 'Pending', source TEXT NOT NULL DEFAULT 'Online',
      note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS idx_bookings_date ON bookings(date);
    CREATE INDEX IF NOT EXISTS idx_bookings_package ON bookings(package_id);
  `);
  if (!db.prepare('PRAGMA table_info(bookings)').all().some((c) => c.name === 'source')) {
    db.exec("ALTER TABLE bookings ADD COLUMN source TEXT NOT NULL DEFAULT 'Online'");
  }
  if (db.prepare('SELECT COUNT(*) AS n FROM packages').get().n === 0) {
    const ins = db.prepare('INSERT INTO packages (name, location, duration, price, capacity, description) VALUES (?, ?, ?, ?, ?, ?)');
    db.exec('BEGIN');
    ins.run('Bali Ultimate', 'Bali', '4 Hari 3 Malam', 1850000, 30, 'Tour pantai, Ubud, dan sunset Tanah Lot.');
    ins.run('Lombok Escape', 'Lombok', '3 Hari 2 Malam', 1450000, 25, 'Gili Islands, Mandalika, dan Air Terjun Tiu Kelep.');
    ins.run('Yogyakarta Heritage', 'Yogyakarta', '3 Hari 2 Malam', 950000, 40, 'Candi Borobudur, Prambanan, dan Malioboro.');
    ins.run('Labuan Bajo Cruise', 'Flores', '5 Hari 4 Malam', 3250000, 20, 'Pinisi cruise, Komodo, dan Pink Beach.');
    db.exec('COMMIT');
  }

  const bookJoin = `
    SELECT b.*, p.name AS package_name, p.location AS package_location, p.price AS package_price, p.duration AS package_duration
    FROM bookings b LEFT JOIN packages p ON p.id = b.package_id`;

  return {
    mode: 'sqlite',
    async getSummary() {
      const counts = db.prepare(`
        SELECT COUNT(*) AS total_bookings,
          COALESCE(SUM(CASE WHEN status != 'Batal' THEN seats ELSE 0 END), 0) AS seats_sold,
          COALESCE(SUM(CASE WHEN status = 'Lunas' THEN seats * COALESCE(p.price, 0) ELSE 0 END), 0) AS revenue,
          COALESCE(SUM(CASE WHEN status = 'Batal' THEN 1 ELSE 0 END), 0) AS cancelled
        FROM bookings b LEFT JOIN packages p ON p.id = b.package_id`).get();
      const activePackages = db.prepare('SELECT COUNT(*) AS n FROM packages WHERE active = 1').get().n;
      const topPackages = db.prepare(`
        SELECT COALESCE(p.name, 'Tanpa paket') AS name, SUM(b.seats) AS seats, COUNT(*) AS bookings,
          SUM(CASE WHEN b.status = 'Lunas' THEN b.seats * COALESCE(p.price, 0) ELSE 0 END) AS revenue
        FROM bookings b LEFT JOIN packages p ON p.id = b.package_id
        WHERE b.status != 'Batal' GROUP BY p.id, p.name ORDER BY seats DESC LIMIT 5`).all();
      const monthlyRows = db.prepare(`
        SELECT substr(date, 1, 7) AS month,
          SUM(CASE WHEN status = 'Lunas' THEN seats * COALESCE(p.price, 0) ELSE 0 END) AS revenue,
          COUNT(*) AS bookings
        FROM bookings b LEFT JOIN packages p ON p.id = b.package_id
        GROUP BY month ORDER BY month DESC LIMIT 6`).all();
      const monthlyMap = new Map(monthlyRows.map((r) => [r.month, r]));
      const monthly = [];
      const now = new Date();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        const row = monthlyMap.get(key);
        monthly.push({ month: key, label: new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(d), revenue: row ? row.revenue : 0, bookings: row ? row.bookings : 0 });
      }
      const today = new Date().toISOString().slice(0, 10);
      const upcoming = db.prepare(`
        SELECT b.id, b.customer, b.date, b.seats, b.status, COALESCE(p.name, 'Tanpa paket') AS package_name
        FROM bookings b LEFT JOIN packages p ON p.id = b.package_id
        WHERE b.date >= ? AND b.status != 'Batal' ORDER BY b.date ASC LIMIT 5`).all(today);
      return { summary: { totalBookings: counts.total_bookings, seatsSold: counts.seats_sold, revenue: counts.revenue, cancelled: counts.cancelled, activePackages }, topPackages, monthly, upcoming };
    },
    async listPackages() {
      return db.prepare(`
        SELECT p.*,
          (SELECT COUNT(*) FROM bookings b WHERE b.package_id = p.id AND b.status != 'Batal') AS booking_count,
          (SELECT COALESCE(SUM(b.seats), 0) FROM bookings b WHERE b.package_id = p.id AND b.status != 'Batal') AS seats_booked
        FROM packages p ORDER BY p.active DESC, p.id DESC`).all();
    },
    async createPackage(d) {
      const info = db.prepare('INSERT INTO packages (name, location, duration, price, capacity, description, active) VALUES (?, ?, ?, ?, ?, ?, ?)').run(d.name, d.location, d.duration, d.price, d.capacity, d.description, d.active ? 1 : 0);
      return db.prepare('SELECT * FROM packages WHERE id = ?').get(Number(info.lastInsertRowid));
    },
    async updatePackage(id, d) {
      const ex = db.prepare('SELECT id FROM packages WHERE id = ?').get(id);
      if (!ex) return null;
      db.prepare('UPDATE packages SET name=?, location=?, duration=?, price=?, capacity=?, description=?, active=? WHERE id=?').run(d.name, d.location, d.duration, d.price, d.capacity, d.description, d.active ? 1 : 0, id);
      return db.prepare('SELECT * FROM packages WHERE id = ?').get(id);
    },
    async deletePackage(id) {
      return db.prepare('DELETE FROM packages WHERE id = ?').run(id).changes > 0;
    },
    async getPackage(id) { return db.prepare('SELECT * FROM packages WHERE id = ?').get(id) || null; },
    async listBookings({ search, status, packageId }) {
      const like = `%${search || ''}%`;
      return db.prepare(`
        ${bookJoin}
        WHERE (? = '' OR b.customer LIKE ? OR b.phone LIKE ? OR p.name LIKE ? OR b.note LIKE ?)
          AND (? = 'Semua' OR b.status = ?)
          AND (? = 0 OR b.package_id = ?)
        ORDER BY b.date DESC, b.id DESC`).all(like, like, like, like, like, status || 'Semua', status || 'Semua', packageId || 0, packageId || 0);
    },
    async getBooking(id) { return db.prepare(`${bookJoin} WHERE b.id = ?`).get(id) || null; },
    async createBooking(d) {
      const info = db.prepare('INSERT INTO bookings (customer, phone, package_id, date, seats, status, source, note) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(d.customer, d.phone, d.package_id, d.date, d.seats, d.status, d.source, d.note);
      return this.getBooking(Number(info.lastInsertRowid));
    },
    async updateBooking(id, d) {
      const ex = db.prepare('SELECT id FROM bookings WHERE id = ?').get(id);
      if (!ex) return null;
      db.prepare('UPDATE bookings SET customer=?, phone=?, package_id=?, date=?, seats=?, status=?, source=?, note=? WHERE id=?').run(d.customer, d.phone, d.package_id, d.date, d.seats, d.status, d.source, d.note, id);
      return this.getBooking(id);
    },
    async deleteBooking(id) { return db.prepare('DELETE FROM bookings WHERE id = ?').run(id).changes > 0; },
    async exportBookings() { return db.prepare(`${bookJoin} ORDER BY b.date DESC, b.id DESC`).all(); },
  };
}

/* ======================== belum dikonfigurasi ======================== */

// Di Vercel tidak ada penyimpanan permanen, jadi SQLite tidak boleh dipakai.
// Kalau env Supabase belum diisi, beri error yang jelas alih-alih menulis file sementara.
function createUnconfiguredStore() {
  const unavailable = async () => {
    const err = new Error('Database belum dikonfigurasi. Set SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di Vercel.');
    err.status = 503;
    throw err;
  };
  const store = { mode: 'unconfigured' };
  for (const method of [
    'getSummary', 'listPackages', 'createPackage', 'updatePackage', 'deletePackage', 'getPackage',
    'listBookings', 'getBooking', 'createBooking', 'updateBooking', 'deleteBooking', 'exportBookings',
  ]) store[method] = unavailable;
  return store;
}

const store = hasSupabase
  ? createSupabaseStore()
  : isServerless
    ? createUnconfiguredStore()
    : createSqliteStore();

module.exports = store;
