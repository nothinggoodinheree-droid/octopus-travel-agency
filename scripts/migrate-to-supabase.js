'use strict';

/*
 * Migrasi data dari SQLite lokal ke Supabase.
 * Jalankan: node scripts/migrate-to-supabase.js
 * Aman dijalankan ulang (upsert berdasarkan id).
 */

const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const root = path.join(__dirname, '..');
const envPath = path.join(root, '.env');
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

const url = process.env.SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('❌ Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY di file .env terlebih dahulu.');
  process.exit(1);
}

const base = url.replace(/\/$/, '') + '/rest/v1';

async function upsert(table, rows) {
  if (!rows.length) return 0;
  const res = await fetch(`${base}/${table}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
    },
    body: JSON.stringify(rows),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${table}: ${text || res.statusText}`);
  return rows.length;
}

async function main() {
  const dbPath = path.join(root, 'data', 'octopus-travel.db');
  if (!fs.existsSync(dbPath)) throw new Error('Database lokal tidak ditemukan: ' + dbPath);
  const db = new DatabaseSync(dbPath, { readOnly: true });

  const packages = db.prepare('SELECT * FROM packages ORDER BY id').all().map((p) => ({
    id: p.id, name: p.name, location: p.location, duration: p.duration,
    price: p.price, capacity: p.capacity, description: p.description,
    active: Boolean(p.active), created_at: p.created_at,
  }));
  const bookings = db.prepare('SELECT * FROM bookings ORDER BY id').all().map((b) => ({
    id: b.id, customer: b.customer, phone: b.phone, package_id: b.package_id,
    date: b.date, seats: b.seats, status: b.status, source: b.source || 'Online',
    note: b.note, created_at: b.created_at,
  }));
  db.close();

  const pCount = await upsert('packages', packages);
  const bCount = await upsert('bookings', bookings);
  console.log(`✅ Migrasi selesai: ${pCount} paket, ${bCount} booking dikirim ke Supabase.`);
}

main().catch((err) => { console.error('❌ Gagal migrasi:', err.message); process.exit(1); });
