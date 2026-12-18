// Proceso de prueba sin conexión. No se incluye en la imagen de producción.
const { merge } = require('./bcp.cjs');
const { createHash } = require('node:crypto');
let i = 0;
function send() {
  if (i === 5) return process.disconnect();
  const suffix = String(++i).padStart(4, '0');
  const currency = i === 2 ? 'Dólares' : 'Soles';
  const rows = merge([], suffix, currency, Array.from({ length: 41 }, (_, n) =>
    ['17/12/2026','-','Prueba',String(n),'1.00','-']));
  process.send({ batch: {
    accountHash: createHash('sha256').update(suffix).digest('hex'),
    account: { currency, suffix, count: rows.length, at: new Date().toISOString() }, rows,
  } });
}
process.on('message', send);
setTimeout(send, 300);
