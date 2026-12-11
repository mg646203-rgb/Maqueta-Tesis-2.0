import { config } from './config.js';
import express from 'express';
import { applySchema, query, waitForDatabase } from './db.js';
import { addClient } from './events.js';
import { connectMqtt, getDevices, mqttStatus } from './mqttBridge.js';
import * as R from './reservas.js';
import { ensureSeedData } from './seed.js';
import { hashPassword, signJwt, signQrToken, verifyJwt, verifyPassword, verifyTotp } from './security.js';
import { todayIso } from './time.js';

const { HttpError } = R;
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

// CORS: la web (Vite, puerto 5173) llama a la API (puerto 4000).
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', process.env.CORS_ORIGIN || '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

// Registro simple de cada solicitud (sirve como evidencia/log para el informe).
app.use((req, res, next) => {
  const t0 = Date.now();
  res.on('finish', () => {
    if (req.path !== '/api/v1/stream') {
      console.log(`[HTTP] ${req.method} ${req.path} -> ${res.statusCode} (${Date.now() - t0} ms)`);
    }
  });
  next();
});

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

function auth(...roles) {
  return (req, res, next) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : req.query.token;
    const payload = verifyJwt(token);
    if (!payload) return next(new HttpError(401, 'Sesión inválida o expirada. Inicia sesión nuevamente.'));
    if (roles.length && !roles.includes(payload.role)) {
      return next(new HttpError(403, 'No tienes permisos para esta acción.', 'CP-06'));
    }
    req.user = payload;
    next();
  };
}

const publicUser = (u) => ({ id: u.id_usuario, fullName: u.nombre, email: u.correo, role: u.rol });
const sessionFor = (u) => ({ token: signJwt({ sub: u.id_usuario, role: u.rol, email: u.correo }), user: publicUser(u) });

// ------------------------------- Salud -------------------------------
app.get('/api/v1/health', wrap(async (req, res) => {
  let db = 'ok';
  try {
    await query('SELECT 1');
  } catch {
    db = 'error';
  }
  res.json({ status: db === 'ok' ? 'ok' : 'degradado', db, mqtt: mqttStatus(), hora: new Date().toISOString() });
}));

// ------------------------------- Autenticación -------------------------------
const MAX_INTENTOS = 5;
const BLOQUEO_MIN = 15;

app.post('/api/v1/auth/login', wrap(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const { rows } = await query('SELECT * FROM usuario WHERE correo = $1', [email]);
  const u = rows[0];
  if (u?.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
    throw new HttpError(423, `Cuenta bloqueada temporalmente por intentos fallidos. Intenta en ${BLOQUEO_MIN} minutos.`);
  }
  if (!u || !verifyPassword(req.body.password, u.password_hash)) {
    if (u) {
      await query(
        `UPDATE usuario SET intentos_fallidos = intentos_fallidos + 1,
           bloqueado_hasta = CASE WHEN intentos_fallidos + 1 >= $2 THEN NOW() + make_interval(mins => $3) ELSE NULL END
         WHERE id_usuario = $1`,
        [u.id_usuario, MAX_INTENTOS, BLOQUEO_MIN]
      );
    }
    throw new HttpError(401, 'Credenciales inválidas. Revisa tu correo y contraseña.');
  }
  if (u.totp_secreto) {
    if (!req.body.totpCode) throw new HttpError(401, 'Ingresa el código de 6 dígitos de tu app autenticadora.', 'MFA_REQUIRED');
    if (!verifyTotp(u.totp_secreto, req.body.totpCode)) throw new HttpError(401, 'Código MFA incorrecto o vencido.', 'INVALID_MFA');
  }
  await query('UPDATE usuario SET intentos_fallidos = 0, bloqueado_hasta = NULL WHERE id_usuario = $1', [u.id_usuario]);
  res.json(sessionFor(u));
}));

app.post('/api/v1/auth/register', wrap(async (req, res) => {
  const { fullName, email, phone, password, acceptedLegal } = req.body;
  const nombre = String(fullName || '').trim().slice(0, 120);
  const correo = String(email || '').trim().toLowerCase();
  if (!acceptedLegal) throw new HttpError(400, 'Debes aceptar el reglamento del recinto y la política de privacidad.');
  if (!nombre) throw new HttpError(400, 'Debes ingresar tu nombre completo.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw new HttpError(400, 'Correo inválido.');
  if (String(password || '').length < 8) throw new HttpError(400, 'La contraseña debe tener al menos 8 caracteres.');
  try {
    const { rows } = await query(
      `INSERT INTO usuario (nombre, correo, telefono, password_hash, rol, consentimiento_legal)
       VALUES ($1, $2, $3, $4, 'player', TRUE) RETURNING *`,
      [nombre, correo, String(phone || '').slice(0, 32), hashPassword(password)]
    );
    res.status(201).json(sessionFor(rows[0]));
  } catch (err) {
    if (err.code === '23505') throw new HttpError(409, 'Ya existe una cuenta registrada con este correo.');
    throw err;
  }
}));

app.get('/api/v1/auth/me', auth(), wrap(async (req, res) => {
  const { rows } = await query('SELECT * FROM usuario WHERE id_usuario = $1', [req.user.sub]);
  if (!rows[0]) throw new HttpError(401, 'Usuario no encontrado.');
  res.json({ user: publicUser(rows[0]) });
}));

// ------------------------------- Cancha y tarifas -------------------------------
app.get('/api/v1/cancha', auth(), wrap(async (req, res) => res.json(await R.getCancha())));
app.put('/api/v1/cancha/tarifa', auth('owner'), wrap(async (req, res) => res.json(await R.updateTarifa(req.body))));
app.get('/api/v1/disponibilidad', auth(), wrap(async (req, res) => {
  res.json(await R.getDisponibilidad(req.query.fecha || todayIso()));
}));

// ------------------------------- Reservas -------------------------------
app.post('/api/v1/reservas', auth('player'), wrap(async (req, res) => {
  res.status(201).json(await R.crearReserva(req.user, req.body));
}));
app.post('/api/v1/reservas/:codigo/pago', auth('player'), wrap(async (req, res) => {
  res.json(await R.pagarReserva(req.user, req.params.codigo, req.body));
}));
app.post('/api/v1/reservas/:codigo/cancelar', auth(), wrap(async (req, res) => {
  res.json(await R.cancelarReserva(req.user, req.params.codigo));
}));
app.get('/api/v1/reservas/mias', auth('player'), wrap(async (req, res) => res.json(await R.misReservas(req.user))));
app.get('/api/v1/reservas', auth('owner', 'staff'), wrap(async (req, res) => {
  res.json(await R.reservasPorFecha(req.query.fecha || todayIso()));
}));
app.get('/api/v1/reservas/:codigo/qr', auth('player'), wrap(async (req, res) => {
  const reserva = await R.getReservaPropia(req.user, req.params.codigo);
  if (!['confirmada', 'en_curso'].includes(reserva.estado)) {
    throw new HttpError(409, 'El QR solo está disponible para reservas pagadas y vigentes.');
  }
  res.json({ reserva, token: signQrToken(reserva.codigo) });
}));

// ------------------------------- Acceso e IoT -------------------------------
app.post('/api/v1/acceso/validar', auth('owner', 'staff'), wrap(async (req, res) => {
  res.json(await R.validarAcceso(req.body.token, req.user));
}));
app.get('/api/v1/acceso/lista-offline', auth('owner', 'staff'), wrap(async (req, res) => {
  res.json(await R.listaOffline());
}));
app.post('/api/v1/acceso/sincronizar', auth('owner', 'staff'), wrap(async (req, res) => {
  res.json(await R.sincronizarOffline(req.body?.eventos, req.user));
}));
app.post('/api/v1/dispositivos/comando', auth('owner', 'staff'), wrap(async (req, res) => {
  res.json(await R.comandoManual(req.user, req.body.accion));
}));
app.get('/api/v1/dispositivos', auth('owner', 'staff'), wrap(async (req, res) => {
  res.json({ mqtt: mqttStatus(), dispositivos: getDevices() });
}));
app.get('/api/v1/eventos', auth('owner', 'staff'), wrap(async (req, res) => res.json(await R.getEventos(req.query.limite))));
app.get('/api/v1/resumen', auth('owner'), wrap(async (req, res) => res.json(await R.getResumen(req.query.fecha || todayIso()))));

// Eventos en vivo (Server-Sent Events). El token va en ?token= porque
// EventSource no permite cabeceras.
app.get('/api/v1/stream', auth(), (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.write(`event: hola\ndata: ${JSON.stringify({ mqtt: mqttStatus() })}\n\n`);
  if (req.user.role !== 'player') {
    getDevices().forEach((d) => res.write(`event: dispositivo\ndata: ${JSON.stringify(d)}\n\n`));
  }
  const remove = addClient(res, req.user);
  req.on('close', remove);
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));

// Manejo de errores: mensajes claros para la web, detalle técnico solo en el log.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message, code: err.code });
  if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
  console.error('[ERROR]', err);
  res.status(500).json({ error: 'Error interno del servidor.' });
});

// ------------------------------- Inicio -------------------------------
async function start() {
  await waitForDatabase();
  await applySchema();
  await ensureSeedData();
  connectMqtt();
  setInterval(() => R.runMaintenance().catch((e) => console.error('[MANTENCIÓN]', e.message)), 20000);
  app.listen(config.port, () => {
    console.log(`[API] CanCha Smart-Complex escuchando en http://localhost:${config.port}/api/v1 (TZ ${process.env.TZ})`);
  });
}

start().catch((err) => {
  console.error('[API] No se pudo iniciar:', err.message);
  process.exit(1);
});
