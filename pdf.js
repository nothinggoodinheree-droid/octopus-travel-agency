'use strict';

/*
 * Generator PDF invoice tanpa dependency.
 * Memakai font standar PDF (Helvetica / Helvetica-Bold) dengan WinAnsiEncoding.
 * Karakter di luar Latin-1 (misal emoji) dibuang agar tidak merusak file.
 */

const PAGE_W = 595;
const PAGE_H = 842;

const NAVY = [0.05, 0.11, 0.24];
const TEAL = [0.05, 0.65, 0.64];
const WHITE = [1, 1, 1];
const INK = [0.11, 0.15, 0.25];
const MUTED = [0.52, 0.57, 0.66];
const LIGHT = [0.955, 0.965, 0.985];
const LINE = [0.87, 0.89, 0.93];
const GREEN = [0.07, 0.51, 0.29];
const ORANGE = [0.72, 0.43, 0.02];
const GREY = [0.45, 0.48, 0.55];

const y = (top) => PAGE_H - top;

function clean(v) {
  return String(v ?? '')
    .replace(/[^\x20-\xFF]/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim();
}

function esc(v) {
  return clean(v).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

function money(n) {
  return 'Rp ' + Number(n || 0).toLocaleString('id-ID');
}

function dateLong(s) {
  const d = new Date(s + 'T00:00:00');
  if (Number.isNaN(d.getTime())) return clean(s);
  return new Intl.DateTimeFormat('id-ID', { day: '2-digit', month: 'long', year: 'numeric' }).format(d);
}

function wrap(text, maxChars) {
  const words = clean(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    if ((current + ' ' + word).trim().length > maxChars) {
      if (current) lines.push(current);
      current = word;
    } else {
      current = (current + ' ' + word).trim();
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : ['-'];
}

function createInvoicePDF(booking) {
  const ops = [];
  const rect = (x, top, w, h, color) => ops.push(`${color.join(' ')} rg ${x} ${y(top + h)} ${w} ${h} re f`);
  const line = (x1, top1, x2, top2, color = LINE, width = 1) =>
    ops.push(`${color.join(' ')} RG ${width} w ${x1} ${y(top1)} m ${x2} ${y(top2)} l S`);
  const text = (x, top, value, { font = 'F1', size = 11, color = INK } = {}) =>
    ops.push(`${color.join(' ')} rg BT /${font} ${size} Tf ${x} ${y(top)} Td (${esc(value)}) Tj ET`);
  const textRight = (xRight, top, value, opts = {}) => {
    const size = opts.size || 11;
    const width = clean(value).length * size * (opts.font === 'F2' ? 0.58 : 0.52);
    text(Math.max(20, xRight - width), top, value, opts);
  };

  const invoiceNo = `INV-${clean(booking.date).replace(/-/g, '')}-${String(booking.id).padStart(4, '0')}`;
  const issued = dateLong(new Date().toISOString().slice(0, 10));
  const price = Number(booking.package_price || 0);
  const total = booking.seats * price;
  const statusColor = booking.status === 'Lunas' ? GREEN : booking.status === 'Pending' ? ORANGE : GREY;

  /* Header */
  rect(0, 0, PAGE_W, 112, NAVY);
  rect(0, 112, PAGE_W, 4, TEAL);
  text(40, 38, 'OCTOPUS TRAVEL AGENCY', { font: 'F2', size: 20, color: WHITE });
  text(40, 60, 'Bukti Transaksi / Invoice Pemesanan', { size: 10.5, color: [0.78, 0.85, 0.96] });
  text(40, 86, invoiceNo, { font: 'F2', size: 12, color: [0.5, 0.9, 0.87] });

  /* Parties */
  text(40, 148, 'DITAGIHKAN KEPADA', { font: 'F2', size: 9, color: TEAL });
  text(40, 172, booking.customer, { font: 'F2', size: 14 });
  text(40, 192, booking.phone || '-', { size: 11, color: MUTED });
  text(40, 210, `Invoice diterbitkan: ${issued}`, { size: 10, color: MUTED });

  text(385, 148, 'STATUS PEMBAYARAN', { font: 'F2', size: 9, color: TEAL });
  text(385, 174, booking.status, { font: 'F2', size: 13, color: statusColor });
  text(385, 198, `Kode Booking #${booking.id}`, { size: 10, color: MUTED });

  line(40, 230, 555, 230);

  /* Table */
  rect(40, 248, 515, 26, LIGHT);
  text(52, 266, 'DESKRIPSI', { font: 'F2', size: 9, color: MUTED });
  text(365, 266, 'QTY', { font: 'F2', size: 9, color: MUTED });
  text(425, 266, 'HARGA', { font: 'F2', size: 9, color: MUTED });
  textRight(555, 266, 'JUMLAH', { font: 'F2', size: 9, color: MUTED });

  text(52, 296, booking.package_name || 'Tanpa paket', { font: 'F2', size: 12 });
  text(52, 313, `${booking.location || '-'} · ${booking.duration || 'Durasi tidak ditentukan'}`, { size: 10, color: MUTED });
  text(52, 330, `Berangkat ${dateLong(booking.date)} · Sumber ${booking.source || 'Online'}`, { size: 10, color: MUTED });
  text(365, 296, String(booking.seats), { size: 11 });
  text(425, 296, money(price), { size: 11 });
  textRight(555, 296, money(total), { font: 'F2', size: 11 });

  line(40, 348, 555, 348);

  /* Totals */
  text(400, 376, 'Subtotal', { size: 11, color: MUTED });
  textRight(555, 376, money(total), { size: 11 });
  text(400, 402, 'Total Pembayaran', { font: 'F2', size: 12 });
  textRight(555, 402, money(total), { font: 'F2', size: 15, color: TEAL });
  if (booking.status === 'Batal') {
    line(400, 410, 555, 410, statusColor, 1.5);
  }

  /* Note */
  line(40, 430, 555, 430);
  text(40, 452, 'CATATAN', { font: 'F2', size: 9, color: TEAL });
  wrap(booking.note || 'Tidak ada catatan khusus.', 78).slice(0, 3).forEach((l, i) => {
    text(40, 472 + i * 16, l, { size: 10.5, color: INK });
  });

  /* Footer */
  rect(0, 748, PAGE_W, 94, [0.97, 0.98, 1]);
  rect(0, 748, PAGE_W, 3, TEAL);
  text(40, 778, 'Terima kasih telah mempercayakan perjalanan Anda kepada kami.', { font: 'F2', size: 11 });
  text(40, 800, 'Simpan invoice ini sebagai bukti pemesanan. Perubahan jadwal dapat dikonfirmasi melalui nomor kontak yang tertera di atas.', { size: 9.5, color: MUTED });
  text(40, 824, 'Octopus Travel Agency · Sistem Manajemen Travel', { size: 9, color: MUTED });

  const stream = ops.join('\n') + '\n';
  const streamBuf = Buffer.from(stream, 'latin1');

  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>`,
    null, // stream object, handled below
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
  ];

  const chunks = [];
  let offset = 0;
  const offsets = [0];

  chunks.push(Buffer.from('%PDF-1.4\n', 'latin1'));
  offset += chunks[0].length;

  objects.forEach((obj, i) => {
    const number = i + 1;
    const body = obj === null
      ? Buffer.concat([
          Buffer.from(`${number} 0 obj\n<< /Length ${streamBuf.length} >>\nstream\n`, 'latin1'),
          streamBuf,
          Buffer.from('\nendstream\nendobj\n', 'latin1'),
        ])
      : Buffer.from(`${number} 0 obj\n${obj}\nendobj\n`, 'latin1');
    offsets.push(offset);
    chunks.push(body);
    offset += body.length;
  });

  const xrefStart = offset;
  let xref = 'xref\n0 7\n0000000000 65535 f \n';
  for (let i = 1; i <= 6; i++) xref += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  xref += `trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  chunks.push(Buffer.from(xref, 'latin1'));
  return Buffer.concat(chunks);
}

module.exports = { createInvoicePDF };
