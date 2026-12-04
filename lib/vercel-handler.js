'use strict';

// Pembungkus Vercel Serverless Function. Semua route di folder api/ memakai
// handler yang sama agar perilakunya identik dengan server lokal.

const { handleApiRequest } = require('./api');

module.exports = async function handler(req, res) {
  try {
    await handleApiRequest(req, res);
  } catch (err) {
    console.error('[api error]', err);
    if (!res.headersSent) {
      const body = JSON.stringify({ ok: false, error: err.message || 'Kesalahan server' });
      res.writeHead(err.status || 500, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(body);
      return;
    }
    res.end();
  }
};
