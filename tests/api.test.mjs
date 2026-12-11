// Pruebas de integración contra la API real (PostgreSQL + MQTT levantados).
// Ejecutar con:  npm run test:api
// Cada prueba indica el caso de prueba (CP) del informe que respalda.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import mqtt from 'mqtt';
import pg from 'pg';
import { totpCode } from '../backend/security.js';

const API = process.env.API_URL || 'http://localhost:4000/api/v1';
const MQTT_URL = process.env.MQTT_URL || 'mqtt://localhost:1883';
const DB_URL = process.env.DATABASE_URL || 'postgres://cancha_admin:cancha_dev_pass@localhost:5432/cancha_smart';

async function call(method, path, body, token) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const pad = (n) => String(n).padStart(2, '0');
const isoDay = (offset) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

let db;
let device;
let playerToken;
let staffToken;
let player2Token;
const results = [];

// Dispositivo de prueba: responde el ack de cada orden, igual que el ESP32 o el gemelo 3D.
function startTestDevice() {
  return new Promise((resolve) => {
    device = mqtt.connect(MQTT_URL, { username: 'gemelo', password: process.env.MQTT_GEMELO_PASSWORD || 'gemelo_dev_pass' });
    device.on('connect', () => device.subscribe('cancha/+/cmd/#', () => resolve()));
    device.on('message', (topic, payload) => {
      const cmd = JSON.parse(payload.toString());
      const idCancha = topic.split('/')[1];
      device.publish(`cancha/${idCancha}/ack`, JSON.stringify({ id: cmd.id, dispositivo: 'GEMELO-3D', ok: true }));
    });
  });
}

before(async () => {
  db = new pg.Client({ connectionString: DB_URL });
  await db.connect();
  await startTestDevice();
  playerToken = (await call('POST', '/auth/login', { email: 'jugador@canchasmart.cl', password: 'Jugador2026!' })).data.token;
  staffToken = (await call('POST', '/auth/login', { email: 'funcionario@canchasmart.cl', password: 'Staff2026!' })).data.token;
  const email2 = `prueba${Date.now()}@test.cl`;
  player2Token = (await call('POST', '/auth/register', { fullName: 'Jugador 2', email: email2, password: 'Prueba2026!', acceptedLegal: true })).data.token;
  assert.ok(playerToken && staffToken && player2Token, 'No se pudo iniciar sesión con los usuarios de prueba');
});

after(async () => {
  console.log('\n=== Resumen de mediciones ===');
  results.forEach((r) => console.log(`- ${r}`));
  device?.end();
  await db?.end();
});

test('CP-01 · 20 solicitudes simultáneas por el mismo horario: solo una gana', async () => {
  const fecha = isoDay(3);
  const libre = (await call('GET', `/disponibilidad?fecha=${fecha}`, null, playerToken)).data.bloques.find((b) => b.estado === 'libre');
  assert.ok(libre, 'No hay bloques libres para la prueba');
  const t0 = Date.now();
  const tokens = Array.from({ length: 20 }, (_, i) => (i % 2 ? playerToken : player2Token));
  const intentos = await Promise.all(
    tokens.map((tk) => call('POST', '/reservas', { fecha, horaInicio: libre.horaInicio }, tk))
  );
  const ok = intentos.filter((r) => r.status === 201);
  const conflictos = intentos.filter((r) => r.status === 409);
  results.push(`CP-01: 20 solicitudes simultáneas -> ${ok.length} creada, ${conflictos.length} rechazadas (409) en ${Date.now() - t0} ms`);
  assert.equal(ok.length, 1);
  assert.equal(conflictos.length, 19);
  const ganador = tokens[intentos.indexOf(ok[0])];
  await call('POST', `/reservas/${ok[0].data.codigo}/cancelar`, null, ganador);
});

test('CP-02 · El dueño no puede guardar una tarifa inválida', async () => {
  const { rows } = await db.query(`SELECT totp_secreto FROM usuario WHERE rol = 'owner' LIMIT 1`);
  const owner = await call('POST', '/auth/login', { email: 'dueno@canchasmart.cl', password: 'Dueno2026!', totpCode: totpCode(rows[0].totp_secreto) });
  assert.equal(owner.status, 200);
  const r = await call('PUT', '/cancha/tarifa', { precioValle: 30000, precioPunta: 20000, horaInicioPunta: '17:00', toleranciaIngresoMin: 15 }, owner.data.token);
  assert.equal(r.status, 400);
});

test('Seguridad · el dueño necesita el código MFA (TOTP)', async () => {
  const sinCodigo = await call('POST', '/auth/login', { email: 'dueno@canchasmart.cl', password: 'Dueno2026!' });
  assert.equal(sinCodigo.status, 401);
  assert.equal(sinCodigo.data.code, 'MFA_REQUIRED');
  const malo = await call('POST', '/auth/login', { email: 'dueno@canchasmart.cl', password: 'Dueno2026!', totpCode: '000000' });
  assert.equal(malo.status, 401);
});

test('CP-06 · Un jugador no puede validar accesos ni dar órdenes a la puerta', async () => {
  assert.equal((await call('POST', '/acceso/validar', { token: 'x' }, playerToken)).status, 403);
  assert.equal((await call('POST', '/dispositivos/comando', { accion: 'abrir' }, playerToken)).status, 403);
});

test('Pago rechazado libera el horario', async () => {
  const fecha = isoDay(4);
  const libre = (await call('GET', `/disponibilidad?fecha=${fecha}`, null, playerToken)).data.bloques.find((b) => b.estado === 'libre');
  const r = await call('POST', '/reservas', { fecha, horaInicio: libre.horaInicio }, playerToken);
  assert.equal(r.status, 201);
  const pago = await call('POST', `/reservas/${r.data.codigo}/pago`, { resultado: 'rechazado' }, playerToken);
  assert.equal(pago.status, 402);
  const disp = (await call('GET', `/disponibilidad?fecha=${fecha}`, null, playerToken)).data.bloques.find((b) => b.horaInicio === libre.horaInicio);
  assert.equal(disp.estado, 'libre');
});

test('CP-04 · QR falsificado o alterado es rechazado', async () => {
  const r = await call('POST', '/acceso/validar', { token: 'CS1.CS-261210-ABCDEF.AAAAAAAAAAAAAAAAAAAAAA' }, staffToken);
  assert.equal(r.data.autorizado, false);
  assert.equal(r.data.motivo, 'qr_invalido');
});

test('CP-05 · QR de una reserva de otro día no abre la puerta', async () => {
  const fecha = isoDay(2);
  const libre = (await call('GET', `/disponibilidad?fecha=${fecha}`, null, playerToken)).data.bloques.find((b) => b.estado === 'libre');
  const r = await call('POST', '/reservas', { fecha, horaInicio: libre.horaInicio }, playerToken);
  await call('POST', `/reservas/${r.data.codigo}/pago`, { resultado: 'aprobado' }, playerToken);
  const qr = await call('GET', `/reservas/${r.data.codigo}/qr`, null, playerToken);
  const v = await call('POST', '/acceso/validar', { token: qr.data.token }, staffToken);
  assert.equal(v.data.autorizado, false);
  assert.equal(v.data.motivo, 'otra_fecha');
  await call('POST', `/reservas/${r.data.codigo}/cancelar`, null, playerToken);
});

test('CP-03 · QR válido en su horario: abre la puerta y enciende luces por MQTT (con ack)', async (t) => {
  const fecha = isoDay(0);
  const disp = (await call('GET', `/disponibilidad?fecha=${fecha}`, null, playerToken)).data;
  const ahora = new Date().getHours() * 60 + new Date().getMinutes();
  const toMin = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
  const actual = disp.bloques.find((b) => toMin(b.horaInicio) <= ahora && ahora < toMin(b.horaFin) && b.estado === 'libre');
  if (!actual) {
    t.skip('No hay un bloque libre en la hora actual (la cancha está cerrada o ocupada). Ejecuta la prueba en horario de atención.');
    return;
  }
  const r = await call('POST', '/reservas', { fecha, horaInicio: actual.horaInicio }, playerToken);
  await call('POST', `/reservas/${r.data.codigo}/pago`, { resultado: 'aprobado' }, playerToken);
  const qr = await call('GET', `/reservas/${r.data.codigo}/qr`, null, playerToken);
  const t0 = Date.now();
  const v = await call('POST', '/acceso/validar', { token: qr.data.token }, staffToken);
  const total = Date.now() - t0;
  assert.equal(v.data.autorizado, true);
  assert.equal(v.data.puerta.ok, true);
  assert.equal(v.data.luces.ok, true);
  results.push(`CP-03: QR -> puerta abierta confirmada en ${v.data.puerta.latenciaMs} ms por MQTT; respuesta total ${total} ms`);
  const reingreso = await call('POST', '/acceso/validar', { token: qr.data.token }, staffToken);
  assert.equal(reingreso.data.motivo, 'reingreso');
});

// ---------------------------------------------------------------------------
// Modo sin conexión
// ---------------------------------------------------------------------------
import crypto from 'node:crypto';
const huella = (tk) => crypto.createHash('sha256').update(tk).digest('hex');

test('Offline · la lista descargable trae huellas, no los QR, y el jugador no puede pedirla', async () => {
  const manana = isoDay(1);
  const libre = (await call('GET', `/disponibilidad?fecha=${manana}`, null, playerToken)).data.bloques.find((b) => b.estado === 'libre');
  const r = await call('POST', '/reservas', { fecha: manana, horaInicio: libre.horaInicio }, playerToken);
  await call('POST', `/reservas/${r.data.codigo}/pago`, { resultado: 'aprobado' }, playerToken);
  const qr = (await call('GET', `/reservas/${r.data.codigo}/qr`, null, playerToken)).data.token;
  assert.equal((await call('GET', '/acceso/lista-offline', null, playerToken)).status, 403);
  const lista = await call('GET', '/acceso/lista-offline', null, staffToken);
  assert.equal(lista.status, 200);
  const entrada = lista.data.entradas.find((e) => e.codigo === r.data.codigo);
  assert.ok(entrada, 'La reserva pagada de mañana debe estar en la lista');
  assert.equal(entrada.huella, huella(qr));
  assert.ok(!JSON.stringify(lista.data).includes(qr), 'La lista no debe contener el QR');
  results.push(`Offline: lista con ${lista.data.entradas.length} reservas pagadas (solo huellas SHA-256)`);
  await call('POST', `/reservas/${r.data.codigo}/cancelar`, null, playerToken);
});

test('Offline · al sincronizar se registran las lecturas sin duplicar y se corrige "no asistió"', async () => {
  // Busca un horario libre hoy y mañana a la misma hora; la reserva se mueve a hoy
  // y se marca "no asistió", como haría el servidor si el recinto quedó sin internet.
  const hoy = isoDay(0);
  const manana = isoDay(1);
  const dHoy = (await call('GET', `/disponibilidad?fecha=${hoy}`, null, playerToken)).data.bloques;
  const dMan = (await call('GET', `/disponibilidad?fecha=${manana}`, null, playerToken)).data.bloques;
  const libre = dMan.find((b) => b.estado === 'libre' && dHoy.some((h) => h.horaInicio === b.horaInicio && h.estado !== 'ocupado' && h.estado !== 'bloqueado'));
  assert.ok(libre, 'No hay un horario libre para la prueba');
  const r = await call('POST', '/reservas', { fecha: manana, horaInicio: libre.horaInicio }, playerToken);
  await call('POST', `/reservas/${r.data.codigo}/pago`, { resultado: 'aprobado' }, playerToken);
  const qr = (await call('GET', `/reservas/${r.data.codigo}/qr`, null, playerToken)).data.token;
  await db.query(`UPDATE reserva SET fecha = $2, estado = 'no_asistio' WHERE codigo = $1`, [r.data.codigo, hoy]);

  const id1 = `test-${Date.now()}-a`;
  const id2 = `test-${Date.now()}-b`;
  const eventos = [
    { id: id1, token: qr, autorizado: true, motivo: 'ingreso', fechaHora: new Date().toISOString(), latenciaMs: 3 },
    { id: id2, token: 'CS1.CS-261210-ABCDEF.AAAAAAAAAAAAAAAAAAAAAA', autorizado: true, motivo: 'ingreso', fechaHora: new Date().toISOString(), latenciaMs: 2 },
  ];
  const s1 = await call('POST', '/acceso/sincronizar', { eventos }, staffToken);
  assert.equal(s1.status, 200);
  assert.equal(s1.data.registrados, 2);
  assert.equal(s1.data.reservasCorregidas, 1);
  const s2 = await call('POST', '/acceso/sincronizar', { eventos }, staffToken);
  assert.equal(s2.data.registrados, 0);
  assert.equal(s2.data.duplicados, 2);

  const { rows: evs } = await db.query(`SELECT id_offline, resultado, motivo, origen FROM evento_acceso WHERE id_offline IN ($1, $2) ORDER BY id_offline`, [id1, id2]);
  assert.deepEqual(evs.map((e) => [e.resultado, e.motivo, e.origen]), [['autorizado', 'ingreso', 'offline'], ['rechazado', 'offline_inconsistente', 'offline']]);
  const { rows: res } = await db.query(`SELECT estado FROM reserva WHERE codigo = $1`, [r.data.codigo]);
  assert.ok(['en_curso', 'finalizada'].includes(res[0].estado), `estado inesperado ${res[0].estado}`);
  results.push(`Offline: 2 lecturas sincronizadas (1 válida, 1 QR falso detectado), reenvío sin duplicados, reserva corregida a "${res[0].estado}"`);
  await db.query(`UPDATE reserva SET estado = 'cancelada' WHERE codigo = $1`, [r.data.codigo]);
});
