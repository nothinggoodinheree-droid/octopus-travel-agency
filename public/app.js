'use strict';

const state = {
  packages: [],
  bookings: [],
  summary: null,
  topPackages: [],
  monthly: [],
  upcoming: [],
  search: '',
  status: 'Semua',
  packageId: 0,
};

const $ = (sel) => document.querySelector(sel);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const rupiah = (n) => 'Rp ' + Number(n || 0).toLocaleString('id-ID');
const compact = (n) => {
  n = Number(n || 0);
  if (n >= 1e9) return (n / 1e9).toFixed(1) + 'M';
  if (n >= 1e6) return (n / 1e6).toFixed(1) + 'jt';
  if (n >= 1e3) return Math.round(n / 1e3) + 'rb';
  return String(n);
};
const fmtDate = (s) => {
  if (!s) return '-';
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(s + 'T00:00:00'));
};
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch('/api/' + path, {
      ...options,
      headers: options.body ? { 'Content-Type': 'application/json' } : {},
    });
  } catch {
    throw new Error('Tidak dapat terhubung ke server');
  }
  const data = await res.json().catch(() => ({ ok: false, error: 'Respons server tidak valid' }));
  if (!res.ok || !data.ok) throw new Error(data.error || 'Permintaan gagal');
  return data;
}

function toast(message, type = 'ok') {
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' error' : '');
  el.textContent = (type === 'error' ? '⚠ ' : '✓ ') + message;
  $('#toastRoot').appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

/* ----------------------------- data ----------------------------- */

async function loadAll() {
  const [summary, packages, bookings] = await Promise.all([
    api('summary'),
    api('packages'),
    api('bookings'),
  ]);
  state.summary = summary.summary;
  state.topPackages = summary.topPackages;
  state.monthly = summary.monthly;
  state.upcoming = summary.upcoming;
  state.packages = packages.packages;
  state.bookings = bookings.bookings;
  renderAll();
}

function renderAll() {
  renderStats();
  renderChart();
  renderTopPackages();
  renderUpcoming();
  renderReminders();
  renderBookings();
  renderPackages();
  renderReport();
}

/* --------------------------- dashboard --------------------------- */

function renderStats() {
  const s = state.summary || {};
  const cards = [
    { label: 'Total Booking', value: s.totalBookings ?? 0, foot: `${s.cancelled ?? 0} dibatalkan`, icon: '🧾', c: '#e8f0ff', a: '#3b6fe0' },
    { label: 'Kursi Terjual', value: s.seatsSold ?? 0, foot: 'Pending + Lunas', icon: '💺', c: '#e6f7f5', a: '#0ea5a4' },
    { label: 'Pendapatan Lunas', value: rupiah(s.revenue), foot: 'Dari booking lunas', icon: '💰', c: '#fff1e8', a: '#ff7a59' },
    { label: 'Paket Aktif', value: s.activePackages ?? 0, foot: 'Siap dipesan', icon: '🧳', c: '#f0ebff', a: '#7c5ce0' },
  ];
  $('#statsGrid').innerHTML = cards.map((c) => `
    <div class="stat" style="--accent-soft:${c.c}">
      <div class="stat-icon">${c.icon}</div>
      <div class="stat-label">${c.label}</div>
      <div class="stat-value">${esc(c.value)}</div>
      <div class="stat-foot">${esc(c.foot)}</div>
    </div>
  `).join('');
}

function renderChart() {
  const rows = state.monthly;
  const max = Math.max(1, ...rows.map((r) => r.revenue));
  $('#revenueChart').innerHTML = rows.map((r) => {
    const h = r.revenue ? Math.max(8, Math.round((r.revenue / max) * 128)) : 4;
    return `
      <div class="chart-col" title="${esc(r.month)} · ${rupiah(r.revenue)}">
        <div class="chart-value">${r.revenue ? compact(r.revenue) : ''}</div>
        <div class="chart-bar ${r.revenue ? '' : 'zero'}" style="height:${h}px"></div>
        <div class="chart-label">${esc(r.label)}</div>
      </div>
    `;
  }).join('');
}

function renderTopPackages() {
  const rows = state.topPackages;
  $('#topPackages').innerHTML = rows.length ? rows.map((r, i) => `
    <div class="top-row">
      <div class="top-rank">${i + 1}</div>
      <div class="top-info">
        <div class="top-name">${esc(r.name)}</div>
        <div class="top-sub">${r.bookings} booking · ${rupiah(r.revenue)}</div>
      </div>
      <div class="top-value">${r.seats} kursi</div>
    </div>
  `).join('') : `<div class="empty"><span class="empty-icon">🧳</span>Belum ada penjualan.</div>`;
}

function renderUpcoming() {
  const rows = state.upcoming;
  $('#upcomingTable').innerHTML = `
    <thead><tr><th>Tanggal</th><th>Pelanggan</th><th>Paket</th><th>Kursi</th><th>Status</th></tr></thead>
    <tbody>${rows.length ? rows.map((r) => `
      <tr>
        <td class="cell-main">${esc(fmtDate(r.date))}</td>
        <td>${esc(r.customer)}</td>
        <td>${esc(r.package_name)}</td>
        <td>${r.seats}</td>
        <td>${statusBadge(r.status)}</td>
      </tr>
    `).join('') : `<tr><td colspan="5" class="empty"><span class="empty-icon">🗓️</span>Belum ada jadwal mendatang.</td></tr>`}</tbody>
  `;
}

/* --------------------------- reminders --------------------------- */

function dayDiff(a, b) {
  return Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / 86400000);
}

function dayBadge(days) {
  if (days < 0) return `<span class="badge badge-batal">Lewat ${Math.abs(days)}h</span>`;
  if (days === 0) return `<span class="badge badge-lunas">Hari ini</span>`;
  if (days <= 3) return `<span class="badge badge-h3">H-${days}</span>`;
  if (days <= 7) return `<span class="badge badge-h7">H-${days}</span>`;
  return `<span class="badge badge-h30">H-${days}</span>`;
}

function reminderTable(rows, { showDays = false, markOld = false, emptyMsg = 'Tidak ada data.' } = {}) {
  const headers = ['Pelanggan', 'Paket', 'Tanggal', ...(showDays ? ['Sisa'] : []), 'Status', 'Aksi'];
  const body = rows.length ? rows.map((b) => {
    const old = markOld && b.created_at && b.created_at.slice(0, 7) !== b.date.slice(0, 7);
    return `
      <tr>
        <td><div class="cell-main">${esc(b.customer)}</div><div class="cell-sub">${esc(b.phone || '-')} · ${esc(b.source || 'Online')}</div></td>
        <td>${esc(b.package_name || 'Tanpa paket')}${old ? '<div class="cell-sub">📌 booking bulan lalu</div>' : ''}</td>
        <td>${esc(fmtDate(b.date))}</td>
        ${showDays ? `<td>${dayBadge(dayDiff(b.date, todayISO()))}</td>` : ''}
        <td>${statusBadge(b.status)}</td>
        <td><div class="row-actions">
          <button class="icon-btn" data-pdf-booking="${b.id}" title="Invoice PDF">📄</button>
          <button class="icon-btn" data-edit-booking="${b.id}" title="Ubah">✏️</button>
        </div></td>
      </tr>`;
  }).join('') : `<tr><td colspan="${headers.length}" class="empty"><span class="empty-icon">🔔</span>${esc(emptyMsg)}</td></tr>`;
  return `<thead><tr>${headers.map((h) => `<th${h === 'Aksi' ? ' style="text-align:right"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody>`;
}

function renderReminders() {
  const today = todayISO();
  const monthKey = today.slice(0, 7);
  const end = new Date(today + 'T00:00:00Z');
  end.setUTCDate(end.getUTCDate() + 30);
  const endISO = end.toISOString().slice(0, 10);
  const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(new Date(today + 'T00:00:00Z'));

  const active = state.bookings.filter((b) => b.status !== 'Batal');
  const walkin = state.bookings.filter((b) => b.date === today && (b.source || 'Online') === 'Walk-in')
    .sort((a, b) => b.id - a.id);
  const within30 = active.filter((b) => b.date >= today && b.date <= endISO).sort((a, b) => a.date.localeCompare(b.date));
  const thisMonth = active.filter((b) => b.date.slice(0, 7) === monthKey).sort((a, b) => a.date.localeCompare(b.date));
  const needAction = within30.filter((b) => b.status === 'Pending');

  const cards = [
    { label: 'Walk-in Hari Ini', value: walkin.length, foot: fmtDate(today), icon: '🏪', c: '#e6f7f5' },
    { label: 'Berangkat ≤ 30 Hari', value: within30.length, foot: `${needAction.length} belum lunas`, icon: '🔔', c: '#fff1e8' },
    { label: 'Booking Bulan Ini', value: thisMonth.length, foot: monthLabel, icon: '📅', c: '#e8f0ff' },
  ];
  $('#reminderStats').innerHTML = cards.map((c) => `
    <div class="stat" style="--accent-soft:${c.c}">
      <div class="stat-icon">${c.icon}</div>
      <div class="stat-label">${c.label}</div>
      <div class="stat-value">${c.value}</div>
      <div class="stat-foot">${esc(c.foot)}</div>
    </div>
  `).join('');

  $('#within30Count').textContent = `${within30.length} booking`;
  $('#walkinSubtitle').textContent = `${fmtDate(today)} · ${walkin.length} tamu datang langsung`;
  $('#thisMonthSubtitle').textContent = `${monthLabel} · ${thisMonth.length} jadwal aktif`;

  $('#within30Table').className = 'table reminder-table';
  $('#within30Table').innerHTML = reminderTable(within30, {
    showDays: true,
    emptyMsg: 'Tidak ada keberangkatan dalam 30 hari ke depan.',
  });
  $('#walkinTable').className = 'table reminder-table';
  $('#walkinTable').innerHTML = reminderTable(walkin, { emptyMsg: 'Belum ada tamu walk-in hari ini.' });
  $('#thisMonthTable').className = 'table reminder-table';
  $('#thisMonthTable').innerHTML = reminderTable(thisMonth, {
    markOld: true,
    emptyMsg: `Belum ada booking untuk ${monthLabel}.`,
  });
}

/* ---------------------------- bookings ---------------------------- */

function statusBadge(status) {
  const cls = status === 'Lunas' ? 'badge-lunas' : status === 'Pending' ? 'badge-pending' : 'badge-batal';
  return `<span class="badge ${cls}">${esc(status)}</span>`;
}

function filteredBookings() {
  const q = state.search.toLowerCase();
  return state.bookings.filter((b) => {
    const hay = `${b.customer} ${b.phone} ${b.package_name || ''} ${b.source || ''} ${b.note || ''}`.toLowerCase();
    return (!q || hay.includes(q))
      && (state.status === 'Semua' || b.status === state.status)
      && (!state.packageId || b.package_id === state.packageId);
  });
}

function renderBookings() {
  const rows = filteredBookings();
  $('#bookingsTable').innerHTML = `
    <thead><tr>
      <th>Pelanggan</th><th>Paket</th><th>Berangkat</th><th>Kursi</th><th>Total</th><th>Status</th><th style="text-align:right">Aksi</th>
    </tr></thead>
    <tbody>${rows.length ? rows.map((b) => {
      const total = b.seats * Number(b.package_price || 0);
      return `
      <tr>
        <td><div class="cell-main">${esc(b.customer)}</div><div class="cell-sub">${esc(b.phone || '-')} · ${esc(b.source || 'Online')}</div></td>
        <td><div>${esc(b.package_name || 'Tanpa paket')}</div><div class="cell-sub">${esc(b.package_location || '')}</div></td>
        <td>${esc(fmtDate(b.date))}</td>
        <td>${b.seats}</td>
        <td class="cell-main">${b.status === 'Batal' ? '-' : rupiah(total)}</td>
        <td>${statusBadge(b.status)}</td>
        <td><div class="row-actions">
          <button class="icon-btn" data-pdf-booking="${b.id}" title="Invoice PDF">📄</button>
          <button class="icon-btn" data-edit-booking="${b.id}" title="Ubah">✏️</button>
          <button class="icon-btn del" data-del-booking="${b.id}" title="Hapus">🗑️</button>
        </div></td>
      </tr>`;
    }).join('') : `<tr><td colspan="7" class="empty"><span class="empty-icon">🔍</span>Tidak ada booking yang cocok.</td></tr>`}</tbody>
  `;
}

function renderPackageFilter() {
  const select = $('#packageFilter');
  const current = state.packageId;
  select.innerHTML = `<option value="0">Semua paket</option>` + state.packages.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
  select.value = String(current || 0);
}

/* ---------------------------- packages ---------------------------- */

function renderPackages() {
  renderPackageFilter();
  const emoji = ['🏝️', '⛵', '🏔️', '🏛️', '🌋', '🐠', '🛶', '🌴'];
  $('#packagesGrid').innerHTML = state.packages.length ? state.packages.map((p, i) => {
    const pct = p.capacity ? Math.min(100, Math.round((p.seats_booked / p.capacity) * 100)) : 0;
    return `
      <div class="package-card ${p.active ? '' : 'inactive'}">
        <div class="package-cover">
          <span class="emoji">${emoji[i % emoji.length]}</span>
          <span class="loc">${esc(p.location)}</span>
        </div>
        <div class="package-body">
          <h3 class="package-name">${esc(p.name)}</h3>
          <div class="package-desc">${esc(p.description || 'Belum ada deskripsi.')}</div>
          <div class="package-meta">
            <div>⏱️<b>${esc(p.duration || '-')}</b></div>
            <div>🎟️<b>${p.booking_count} booking</b></div>
            <div>👥<b>${p.seats_booked}/${p.capacity || '∞'}</b></div>
          </div>
          <div class="progress"><span style="width:${pct}%"></span></div>
          <div class="package-foot">
            <div class="package-price">${rupiah(p.price)}<br><small>/ orang</small></div>
            <div class="row-actions">
              <button class="icon-btn" data-edit-package="${p.id}" title="Ubah">✏️</button>
              <button class="icon-btn del" data-del-package="${p.id}" title="Hapus">🗑️</button>
            </div>
          </div>
        </div>
      </div>`;
  }).join('') : `<div class="card empty"><span class="empty-icon">🧳</span>Belum ada paket. Tambahkan paket wisata pertama Anda.</div>`;
}

/* ----------------------------- report ----------------------------- */

function renderReport() {
  const rows = state.packages.map((p) => {
    const related = state.bookings.filter((b) => b.package_id === p.id && b.status !== 'Batal');
    const seats = related.reduce((n, b) => n + b.seats, 0);
    const revenue = related.filter((b) => b.status === 'Lunas').reduce((n, b) => n + b.seats * p.price, 0);
    return { name: p.name, count: related.length, seats, revenue };
  }).sort((a, b) => b.revenue - a.revenue);

  $('#reportTable').innerHTML = `
    <thead><tr><th>Paket</th><th>Booking</th><th>Kursi Terjual</th><th>Pendapatan</th></tr></thead>
    <tbody>${rows.length ? rows.map((r) => `
      <tr><td class="cell-main">${esc(r.name)}</td><td>${r.count}</td><td>${r.seats}</td><td class="cell-main">${rupiah(r.revenue)}</td></tr>
    `).join('') : `<tr><td colspan="4" class="empty">Belum ada data.</td></tr>`}</tbody>
  `;
}

/* ----------------------------- modal ----------------------------- */

function openModal({ title, subtitle, body, submitLabel, onSubmit }) {
  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop" id="modalBackdrop">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div><h3>${esc(title)}</h3><p>${esc(subtitle)}</p></div>
          <button class="modal-close" id="modalClose" aria-label="Tutup">✕</button>
        </div>
        <form id="modalForm">
          <div class="modal-body">${body}</div>
          <div class="modal-foot">
            <button type="button" class="btn btn-outline" id="modalCancel">Batal</button>
            <button type="submit" class="btn btn-primary">${esc(submitLabel)}</button>
          </div>
        </form>
      </div>
    </div>`;
  const close = () => { root.innerHTML = ''; };
  $('#modalClose').onclick = close;
  $('#modalCancel').onclick = close;
  $('#modalBackdrop').onclick = (e) => { if (e.target.id === 'modalBackdrop') close(); };
  document.addEventListener('keydown', function onEsc(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); }
  });
  $('#modalForm').onsubmit = async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button[type="submit"]');
    btn.disabled = true;
    btn.textContent = 'Menyimpan...';
    try { await onSubmit(new FormData(e.target)); close(); }
    catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = submitLabel; }
  };
}

function packageOptions(selected) {
  return `<option value="">Tanpa paket</option>` + state.packages.map((p) =>
    `<option value="${p.id}" ${Number(selected) === p.id ? 'selected' : ''}>${esc(p.name)} · ${rupiah(p.price)}</option>`
  ).join('');
}

function openBookingModal(id) {
  const b = state.bookings.find((x) => x.id === id);
  const edit = Boolean(b);
  openModal({
    title: edit ? 'Ubah Booking' : 'Booking Baru',
    subtitle: edit ? `Booking #${b.id}` : 'Isi detail pemesanan pelanggan.',
    submitLabel: edit ? 'Simpan Perubahan' : 'Tambah Booking',
    body: `
      <div class="form-grid">
        <div class="field full"><label>Nama Pelanggan <span>*</span></label><input name="customer" aria-label="Nama Pelanggan" required value="${esc(b?.customer || '')}" placeholder="Nama lengkap" /></div>
        <div class="field"><label>No. HP / WA</label><input name="phone" aria-label="No HP atau WhatsApp" value="${esc(b?.phone || '')}" placeholder="08xxxxxxxxxx" /></div>
        <div class="field"><label>Paket Wisata</label><select name="package_id" aria-label="Paket Wisata">${packageOptions(b?.package_id)}</select></div>
        <div class="field"><label>Tanggal Berangkat <span>*</span></label><input type="date" name="date" aria-label="Tanggal Berangkat" required value="${esc(b?.date || todayISO())}" /></div>
        <div class="field"><label>Jumlah Kursi <span>*</span></label><input type="number" name="seats" aria-label="Jumlah Kursi" min="1" required value="${b?.seats || 1}" /></div>
        <div class="field"><label>Status</label><select name="status" aria-label="Status Booking">
          ${['Pending', 'Lunas', 'Batal'].map((s) => `<option ${s === (b?.status || 'Pending') ? 'selected' : ''}>${s}</option>`).join('')}
        </select></div>
        <div class="field"><label>Sumber Booking</label><select name="source" aria-label="Sumber Booking">
          ${['Online', 'Walk-in'].map((s) => `<option ${s === (b?.source || 'Online') ? 'selected' : ''}>${s}</option>`).join('')}
        </select></div>
        <div class="field"><label>Catatan</label><input name="note" aria-label="Catatan" value="${esc(b?.note || '')}" placeholder="Opsional" /></div>
      </div>`,
    onSubmit: async (form) => {
      const payload = {
        customer: form.get('customer'), phone: form.get('phone'),
        package_id: form.get('package_id'), date: form.get('date'),
        seats: Number(form.get('seats')), status: form.get('status'),
        source: form.get('source'), note: form.get('note'),
      };
      await api(edit ? `bookings/${id}` : 'bookings', {
        method: edit ? 'PUT' : 'POST', body: JSON.stringify(payload),
      });
      toast(edit ? 'Booking diperbarui' : 'Booking berhasil ditambahkan');
      await loadAll();
    },
  });
}

function openPackageModal(id) {
  const p = state.packages.find((x) => x.id === id);
  const edit = Boolean(p);
  openModal({
    title: edit ? 'Ubah Paket' : 'Paket Wisata Baru',
    subtitle: edit ? `Paket #${p.id}` : 'Atur destinasi, harga, dan kapasitas.',
    submitLabel: edit ? 'Simpan Perubahan' : 'Tambah Paket',
    body: `
      <div class="form-grid">
        <div class="field full"><label>Nama Paket <span>*</span></label><input name="name" aria-label="Nama Paket" required value="${esc(p?.name || '')}" placeholder="Contoh: Bali Ultimate" /></div>
        <div class="field"><label>Lokasi <span>*</span></label><input name="location" aria-label="Lokasi" required value="${esc(p?.location || '')}" placeholder="Contoh: Bali" /></div>
        <div class="field"><label>Durasi</label><input name="duration" aria-label="Durasi" value="${esc(p?.duration || '')}" placeholder="4 Hari 3 Malam" /></div>
        <div class="field"><label>Harga per Orang (Rp) <span>*</span></label><input type="number" name="price" aria-label="Harga per Orang" min="0" required value="${p?.price ?? 0}" /></div>
        <div class="field"><label>Kapasitas Kursi</label><input type="number" name="capacity" aria-label="Kapasitas Kursi" min="0" value="${p?.capacity ?? 0}" /></div>
        <div class="field full"><label>Deskripsi</label><textarea name="description" aria-label="Deskripsi" placeholder="Singkatnya, apa saja yang didapat?">${esc(p?.description || '')}</textarea></div>
        <div class="field full"><label style="display:flex;flex-direction:row;align-items:center;gap:8px">
          <input type="checkbox" name="active" value="1" style="width:auto" ${p ? (p.active ? 'checked' : '') : 'checked'} /> Aktif (bisa dipesan)
        </label></div>
      </div>`,
    onSubmit: async (form) => {
      const payload = {
        name: form.get('name'), location: form.get('location'), duration: form.get('duration'),
        price: Number(form.get('price')), capacity: Number(form.get('capacity')),
        description: form.get('description'), active: form.get('active') ? 1 : 0,
      };
      await api(edit ? `packages/${id}` : 'packages', {
        method: edit ? 'PUT' : 'POST', body: JSON.stringify(payload),
      });
      toast(edit ? 'Paket diperbarui' : 'Paket berhasil ditambahkan');
      await loadAll();
    },
  });
}

/* -------------------------- invoice PDF -------------------------- */

async function fetchInvoiceBlob(id) {
  const res = await fetch(`/api/bookings/${id}/pdf`);
  if (!res.ok) throw new Error('Gagal membuat invoice PDF');
  return res.blob();
}

async function downloadInvoice(id) {
  try {
    const blob = await fetchInvoiceBlob(id);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `invoice-${id}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Invoice PDF tersimpan');
  } catch (err) { toast(err.message, 'error'); }
}

async function shareInvoice(id) {
  const b = state.bookings.find((x) => x.id === id);
  if (!navigator.share || !navigator.canShare) {
    toast('Share file tidak didukung browser ini. Unduh PDF lalu kirim manual.', 'error');
    return;
  }
  try {
    const blob = await fetchInvoiceBlob(id);
    const file = new File([blob], `invoice-${id}.pdf`, { type: 'application/pdf' });
    if (!navigator.canShare({ files: [file] })) {
      toast('Browser ini tidak bisa membagikan file PDF. Unduh lalu kirim manual.', 'error');
      return;
    }
    await navigator.share({
      files: [file],
      title: `Invoice ${b.customer}`,
      text: `Detail transaksi ${b.customer} - ${b.package_name || 'Tanpa paket'}`,
    });
    toast('Invoice siap dikirim');
  } catch (err) {
    if (err.name !== 'AbortError') toast(err.message, 'error');
  }
}

async function copyWaMessage(id) {
  const b = state.bookings.find((x) => x.id === id);
  const p = state.packages.find((x) => x.id === b.package_id);
  const inv = `INV-${String(b.date).replaceAll('-', '')}-${String(b.id).padStart(4, '0')}`;
  const total = b.seats * Number(p?.price || b.package_price || 0);
  const message = [
    `Halo ${b.customer}, berikut detail transaksi Anda:`,
    '',
    `No. Invoice  : ${inv}`,
    `Paket        : ${b.package_name || 'Tanpa paket'}`,
    `Berangkat    : ${fmtDate(b.date)}`,
    `Jumlah kursi : ${b.seats}`,
    `Total        : ${rupiah(total)}`,
    `Status       : ${b.status}`,
    '',
    'Invoice PDF saya lampirkan pada pesan terpisah. Terima kasih telah memesan bersama Octopus Travel Agency.',
  ].join('\n');
  try {
    await navigator.clipboard.writeText(message);
    toast('Pesan WhatsApp disalin');
  } catch {
    toast('Gagal menyalin pesan', 'error');
  }
}

function showInvoiceModal(id) {
  const b = state.bookings.find((x) => x.id === id);
  if (!b) return;
  const p = state.packages.find((x) => x.id === b.package_id);
  const inv = `INV-${String(b.date).replaceAll('-', '')}-${String(b.id).padStart(4, '0')}`;
  const total = b.seats * Number(p?.price || b.package_price || 0);

  const root = $('#modalRoot');
  root.innerHTML = `
    <div class="modal-backdrop" id="invoiceBackdrop">
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div><h3>Kirim Invoice ke Tamu</h3><p>${esc(inv)}</p></div>
          <button class="modal-close" id="invoiceClose" aria-label="Tutup">✕</button>
        </div>
        <div class="modal-body">
          <div class="invoice-preview">
            <div class="preview-top">🐙 OCTOPUS TRAVEL AGENCY <span>${statusBadge(b.status)}</span></div>
            <div class="preview-row"><span>Pelanggan</span><b>${esc(b.customer)}</b></div>
            <div class="preview-row"><span>Paket</span><b>${esc(b.package_name || 'Tanpa paket')}</b></div>
            <div class="preview-row"><span>Berangkat</span><b>${esc(fmtDate(b.date))}</b></div>
            <div class="preview-row"><span>Kursi</span><b>${b.seats}</b></div>
            <div class="preview-row"><span>Sumber</span><b>${esc(b.source || 'Online')}</b></div>
            <div class="preview-row total"><span>Total</span><b>${rupiah(total)}</b></div>
          </div>
          <button class="btn btn-primary btn-block" id="sharePdfBtn">📤 Bagikan / Kirim PDF</button>
          <div class="action-row">
            <button class="btn btn-outline" id="downloadPdfBtn">⬇️ Unduh PDF</button>
            <button class="btn btn-outline" id="copyWaBtn">💬 Salin Pesan WA</button>
          </div>
          <p class="field-hint" style="margin-top:12px;line-height:1.6">
            Di HP, tombol <b>Bagikan</b> membuka pilihan aplikasi (WhatsApp, email, dll) bersama file PDF.
            Di laptop, unduh PDF lalu lampirkan manual ke WhatsApp/email tamu.
          </p>
        </div>
      </div>
    </div>`;

  const close = () => { root.innerHTML = ''; };
  $('#invoiceClose').onclick = close;
  $('#invoiceBackdrop').onclick = (e) => { if (e.target.id === 'invoiceBackdrop') close(); };
  $('#sharePdfBtn').onclick = () => shareInvoice(id);
  $('#downloadPdfBtn').onclick = () => downloadInvoice(id);
  $('#copyWaBtn').onclick = () => copyWaMessage(id);
  document.addEventListener('keydown', function onEsc(e) {
    if (e.key === 'Escape') { close(); document.removeEventListener('keydown', onEsc); }
  });
}

async function removeItem(kind, id) {
  if (!confirm(`Yakin hapus ${kind} ini? Tindakan ini tidak dapat dibatalkan.`)) return;
  try {
    await api(`${kind}/${id}`, { method: 'DELETE' });
    toast(`${kind === 'bookings' ? 'Booking' : 'Paket'} dihapus`);
    await loadAll();
  } catch (err) { toast(err.message, 'error'); }
}

/* -------------------------- navigation -------------------------- */

const TITLES = {
  dashboard: ['RINGKASAN USAHA', 'Dashboard'],
  bookings: ['PEMESANAN PELANGGAN', 'Data Booking'],
  reminders: ['PENGINGAT & JADWAL', 'Pengingat Booking'],
  packages: ['DESTINASI & HARGA', 'Paket Wisata'],
  reports: ['ANALISIS PENJUALAN', 'Laporan'],
};

let currentView = 'dashboard';

function moveIndicator() {
  const indicator = $('#navIndicator');
  const active = $('#nav')?.querySelector('.nav-item.active');
  if (!indicator || !active) return;
  indicator.style.transform = `translateY(${active.offsetTop}px)`;
  indicator.style.height = `${active.offsetHeight}px`;
}

function isMobileNav() {
  return window.matchMedia('(max-width: 760px)').matches;
}

function syncMenuAria() {
  const expanded = isMobileNav()
    ? document.body.classList.contains('sidebar-open')
    : !document.body.classList.contains('sidebar-collapsed');
  $('#menuToggle').setAttribute('aria-expanded', String(expanded));
}

function closeMobileNav() {
  document.body.classList.remove('sidebar-open');
  syncMenuAria();
}

function toggleMenu() {
  if (isMobileNav()) {
    document.body.classList.toggle('sidebar-open');
  } else {
    document.body.classList.toggle('sidebar-collapsed');
    try { localStorage.setItem('ota-sidebar-collapsed', document.body.classList.contains('sidebar-collapsed') ? '1' : '0'); } catch { /* ignore */ }
    setTimeout(moveIndicator, 300);
  }
  syncMenuAria();
}

function goto(view) {
  const buttons = Array.from(document.querySelectorAll('.nav-item'));
  const oldIndex = buttons.findIndex((b) => b.dataset.view === currentView);
  const newIndex = buttons.findIndex((b) => b.dataset.view === view);

  buttons.forEach((b) => b.classList.toggle('active', b.dataset.view === view));
  document.querySelectorAll('.view').forEach((v) => {
    const active = v.id === `view-${view}`;
    v.classList.toggle('active', active);
    v.classList.remove('slide-left', 'slide-right');
    if (active && view !== currentView) {
      const cls = oldIndex < newIndex ? 'slide-right' : 'slide-left';
      v.classList.add(cls);
      v.addEventListener('animationend', () => v.classList.remove(cls), { once: true });
    }
  });

  $('#pageEyebrow').textContent = TITLES[view][0];
  $('#pageTitle').textContent = TITLES[view][1];
  currentView = view;
  moveIndicator();
  if (isMobileNav()) closeMobileNav();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ---------------------------- events ---------------------------- */

function bindEvents() {
  $('#menuToggle').onclick = toggleMenu;
  $('#sidebarOverlay').onclick = closeMobileNav;
  window.addEventListener('resize', () => {
    if (!isMobileNav()) document.body.classList.remove('sidebar-open');
    syncMenuAria();
    moveIndicator();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeMobileNav();
  });

  $('#nav').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-view]');
    if (btn) goto(btn.dataset.view);
  });
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-goto]');
    if (target) goto(target.dataset.goto);
  });

  $('#quickAddBtn').onclick = () => openBookingModal();
  $('#addBookingBtn').onclick = () => openBookingModal();
  $('#addPackageBtn').onclick = () => openPackageModal();

  document.addEventListener('click', (e) => {
    const editB = e.target.closest('[data-edit-booking]');
    const delB = e.target.closest('[data-del-booking]');
    const pdfB = e.target.closest('[data-pdf-booking]');
    const editP = e.target.closest('[data-edit-package]');
    const delP = e.target.closest('[data-del-package]');
    if (pdfB) showInvoiceModal(Number(pdfB.dataset.pdfBooking));
    if (editB) openBookingModal(Number(editB.dataset.editBooking));
    if (delB) removeItem('bookings', Number(delB.dataset.delBooking));
    if (editP) openPackageModal(Number(editP.dataset.editPackage));
    if (delP) removeItem('packages', Number(delP.dataset.delPackage));
  });

  let timer;
  $('#searchInput').addEventListener('input', (e) => {
    clearTimeout(timer);
    const value = e.target.value;
    timer = setTimeout(() => { state.search = value; renderBookings(); }, 180);
  });
  $('#statusFilter').onchange = (e) => { state.status = e.target.value; renderBookings(); };
  $('#packageFilter').onchange = (e) => { state.packageId = Number(e.target.value); renderBookings(); };
}

async function init() {
  $('#todayLabel').textContent = new Intl.DateTimeFormat('id-ID', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
  }).format(new Date());
  try { if (localStorage.getItem('ota-sidebar-collapsed') === '1') document.body.classList.add('sidebar-collapsed'); } catch { /* ignore */ }
  bindEvents();
  syncMenuAria();
  moveIndicator();
  window.addEventListener('load', moveIndicator);
  try {
    const meta = await api('meta');
    const badge = $('#dbMode');
    if (badge) {
      badge.textContent = meta.mode === 'supabase' ? 'Supabase' : 'Lokal';
      badge.classList.toggle('supabase', meta.mode === 'supabase');
    }
  } catch { /* mode default tetap lokal */ }
  try {
    await loadAll();
  } catch (err) {
    toast(err.message, 'error');
  }
}

init();

/* ------------------------------ PWA ------------------------------ */

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* PWA opsional; aplikasi tetap berjalan tanpa service worker. */
    });
  });
}
