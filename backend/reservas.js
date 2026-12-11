import crypto from 'node:crypto';
import { config } from './config.js';
import { query, withTransaction } from './db.js';
import { broadcast } from './events.js';
import { sendCommand } from './mqttBridge.js';
import { parseQrToken, signQrToken } from './security.js';
import { addDaysIso, fromMinutes, localDateTime, nowMinutes, todayIso, toMinutes } from './time.js';

export class HttpError extends Error {
  constructor(status, message, code) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

// ---------------------------------------------------------------------------
// Cancha piloto y tarifa vigente
// ---------------------------------------------------------------------------
export async function getCancha() {
  const { rows } = await query(
    `SELECT c.*, r.nombre AS recinto, r.comuna,
            rp.precio_valle, rp.precio_punta, rp.hora_inicio_punta, rp.tolerancia_ingreso_min
     FROM cancha c
     JOIN recinto r ON r.id_recinto = c.id_recinto
     JOIN LATERAL (SELECT * FROM regla_precio WHERE id_cancha = c.id_cancha
                   ORDER BY vigente_desde DESC, id_regla DESC LIMIT 1) rp ON TRUE
     WHERE c.activa ORDER BY c.id_cancha LIMIT 1`
  );
  if (!rows[0]) throw new HttpError(500, 'No hay una cancha configurada.');
  const c = rows[0];
  return {
    id: c.id_cancha,
    nombre: c.nombre,
    recinto: c.recinto,
    comuna: c.comuna,
    superficie: c.superficie,
    dimensiones: c.dimensiones,
    potenciaLuzKw: Number(c.potencia_luz_kw),
    horaApertura: c.hora_apertura.slice(0, 5),
    horaCierre: c.hora_cierre.slice(0, 5),
    duracionBloqueMin: c.duracion_bloque_min,
    tarifa: {
      precioValle: c.precio_valle,
      precioPunta: c.precio_punta,
      horaInicioPunta: c.hora_inicio_punta.slice(0, 5),
      toleranciaIngresoMin: c.tolerancia_ingreso_min,
    },
  };
}

export async function updateTarifa({ precioValle, precioPunta, horaInicioPunta, toleranciaIngresoMin }) {
  const cancha = await getCancha();
  const valle = Number(precioValle);
  const punta = Number(precioPunta);
  const tol = Number(toleranciaIngresoMin);
  if (!Number.isInteger(valle) || valle < 1000 || !Number.isInteger(punta) || punta < valle) {
    throw new HttpError(400, 'Las tarifas deben ser enteras, mayores a $1.000 y punta ≥ valle.', 'CP-02');
  }
  if (!/^\d{2}:\d{2}$/.test(String(horaInicioPunta))) throw new HttpError(400, 'Hora de inicio de punta inválida.');
  if (!Number.isInteger(tol) || tol < 0 || tol > 60) throw new HttpError(400, 'La tolerancia debe estar entre 0 y 60 minutos.');
  await query(
    `INSERT INTO regla_precio (id_cancha, precio_valle, precio_punta, hora_inicio_punta, tolerancia_ingreso_min)
     VALUES ($1, $2, $3, $4, $5)`,
    [cancha.id, valle, punta, horaInicioPunta, tol]
  );
  return getCancha();
}

function priceFor(cancha, horaInicio) {
  const punta = toMinutes(horaInicio) >= toMinutes(cancha.tarifa.horaInicioPunta);
  return { tipo: punta ? 'punta' : 'valle', precio: punta ? cancha.tarifa.precioPunta : cancha.tarifa.precioValle };
}

function buildBlocks(cancha) {
  const blocks = [];
  const step = cancha.duracionBloqueMin;
  for (let m = toMinutes(cancha.horaApertura); m + step <= toMinutes(cancha.horaCierre); m += step) {
    blocks.push({ horaInicio: fromMinutes(m), horaFin: fromMinutes(m + step) });
  }
  return blocks;
}

const ESTADOS_VIGENTES = ['pendiente_pago', 'confirmada', 'en_curso', 'finalizada', 'no_asistio'];

// ---------------------------------------------------------------------------
// Mantención periódica: expira bloqueos, finaliza turnos y marca inasistencias.
// ---------------------------------------------------------------------------
export async function expireHolds() {
  await query(
    `UPDATE reserva SET estado = 'expirada'
     WHERE estado = 'pendiente_pago' AND bloqueo_expira_en < NOW()`
  );
}

export async function runMaintenance() {
  await expireHolds();
  const hoy = todayIso();
  const ahora = fromMinutes(nowMinutes());

  // Turnos en curso cuyo horario terminó -> finalizada + apagar luces.
  const { rows: terminadas } = await query(
    `UPDATE reserva SET estado = 'finalizada'
     WHERE estado = 'en_curso' AND (fecha < $1 OR (fecha = $1 AND hora_fin <= $2))
     RETURNING id_reserva, codigo, id_cancha`,
    [hoy, ahora]
  );
  for (const r of terminadas) {
    broadcast('reserva', { codigo: r.codigo, estado: 'finalizada' });
    // Solo apaga si no hay otro turno en curso en la misma cancha.
    const { rows: otra } = await query(
      `SELECT 1 FROM reserva WHERE id_cancha = $1 AND estado = 'en_curso' LIMIT 1`,
      [r.id_cancha]
    );
    if (!otra.length) {
      await sendCommand({ idCancha: r.id_cancha, tipo: 'luces', accion: 'apagar', origen: 'fin_reserva', idReserva: r.id_reserva });
    }
  }

  // Reservas confirmadas que nunca ingresaron -> no_asistio.
  const { rows: ausentes } = await query(
    `UPDATE reserva SET estado = 'no_asistio'
     WHERE estado = 'confirmada' AND (fecha < $1 OR (fecha = $1 AND hora_fin <= $2))
     RETURNING codigo`,
    [hoy, ahora]
  );
  ausentes.forEach((r) => broadcast('reserva', { codigo: r.codigo, estado: 'no_asistio' }));
}

// ---------------------------------------------------------------------------
// Disponibilidad
// ---------------------------------------------------------------------------
export async function getDisponibilidad(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fecha))) throw new HttpError(400, 'Fecha inválida (formato AAAA-MM-DD).');
  await expireHolds();
  const cancha = await getCancha();
  const { rows } = await query(
    `SELECT hora_inicio, estado FROM reserva
     WHERE id_cancha = $1 AND fecha = $2 AND estado = ANY($3)`,
    [cancha.id, fecha, ESTADOS_VIGENTES]
  );
  const ocupados = new Map(rows.map((r) => [r.hora_inicio.slice(0, 5), r.estado]));
  const hoy = todayIso();
  const ahora = nowMinutes();
  const bloques = buildBlocks(cancha).map((b) => {
    const pasado = fecha < hoy || (fecha === hoy && toMinutes(b.horaFin) <= ahora);
    const estadoReserva = ocupados.get(b.horaInicio);
    return {
      ...b,
      ...priceFor(cancha, b.horaInicio),
      estado: pasado ? 'pasado' : estadoReserva ? (estadoReserva === 'pendiente_pago' ? 'bloqueado' : 'ocupado') : 'libre',
    };
  });
  return { fecha, cancha, bloques };
}

// ---------------------------------------------------------------------------
// Reservas
// ---------------------------------------------------------------------------
function mapReserva(r) {
  return {
    codigo: r.codigo,
    fecha: r.fecha,
    horaInicio: r.hora_inicio.slice(0, 5),
    horaFin: r.hora_fin.slice(0, 5),
    precio: r.precio,
    tipoTarifa: r.tipo_tarifa,
    estado: r.estado,
    bloqueoExpiraEn: r.bloqueo_expira_en,
    ingresoEn: r.ingreso_en,
    creadoEn: r.creado_en,
    usuario: r.usuario_nombre ? { nombre: r.usuario_nombre, correo: r.usuario_correo } : undefined,
  };
}

function newCodigo(fecha) {
  return `CS-${fecha.replaceAll('-', '').slice(2)}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

// Paso 1: bloquea el horario mientras el jugador paga (pendiente_pago).
export async function crearReserva(user, { fecha, horaInicio }) {
  const hoy = todayIso();
  if (!fecha || fecha < hoy || fecha > addDaysIso(hoy, config.maxDaysAhead)) {
    throw new HttpError(400, `Solo se puede reservar desde hoy hasta ${config.maxDaysAhead} días más.`);
  }
  await expireHolds();
  const cancha = await getCancha();
  const bloque = buildBlocks(cancha).find((b) => b.horaInicio === horaInicio);
  if (!bloque) throw new HttpError(400, 'El horario solicitado no existe.');
  if (fecha === hoy && toMinutes(bloque.horaFin) <= nowMinutes()) {
    throw new HttpError(400, 'Ese horario ya pasó.');
  }
  const { tipo, precio } = priceFor(cancha, horaInicio);
  try {
    const { rows } = await query(
      `INSERT INTO reserva (codigo, id_cancha, id_usuario, fecha, hora_inicio, hora_fin, precio, tipo_tarifa, estado, bloqueo_expira_en)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'pendiente_pago', NOW() + make_interval(mins => $9))
       RETURNING *`,
      [newCodigo(fecha), cancha.id, user.sub, fecha, bloque.horaInicio, bloque.horaFin, precio, tipo, config.holdMinutes]
    );
    broadcast('reserva', { fecha, horaInicio, estado: 'bloqueado' });
    return mapReserva(rows[0]);
  } catch (err) {
    if (err.code === '23505') {
      throw new HttpError(409, 'Ese horario acaba de ser tomado por otra persona. Elige otro.', 'CP-01');
    }
    throw err;
  }
}

// Paso 2: pasarela de pago SIMULADA. Confirma o libera el horario.
export async function pagarReserva(user, codigo, { resultado }) {
  const out = await withTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT * FROM reserva WHERE codigo = $1 AND id_usuario = $2 FOR UPDATE`,
      [codigo, user.sub]
    );
    const r = rows[0];
    if (!r) throw new HttpError(404, 'Reserva no encontrada.');
    if (r.estado !== 'pendiente_pago') throw new HttpError(409, `La reserva está ${r.estado}, no se puede pagar.`);
    if (new Date(r.bloqueo_expira_en) < new Date()) {
      await db.query(`UPDATE reserva SET estado = 'expirada' WHERE id_reserva = $1`, [r.id_reserva]);
      return { expirada: true };
    }
    const aprobado = resultado === 'aprobado';
    await db.query(
      `INSERT INTO pago (id_reserva, monto, estado, referencia) VALUES ($1, $2, $3, $4)`,
      [r.id_reserva, r.precio, aprobado ? 'aprobado' : 'rechazado', `SIM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`]
    );
    const upd = await db.query(
      `UPDATE reserva SET estado = $2, bloqueo_expira_en = NULL WHERE id_reserva = $1 RETURNING *`,
      [r.id_reserva, aprobado ? 'confirmada' : 'cancelada']
    );
    return { aprobado, reserva: upd.rows[0] };
  });
  if (out.expirada) throw new HttpError(409, 'El tiempo para pagar expiró y el horario fue liberado.');
  const r = out.reserva;
  broadcast('reserva', { fecha: r.fecha, horaInicio: r.hora_inicio.slice(0, 5), estado: r.estado });
  if (!out.aprobado) throw new HttpError(402, 'Pago rechazado. El horario fue liberado.');
  return mapReserva(r);
}

export async function cancelarReserva(user, codigo) {
  const params = [codigo];
  let filtroUsuario = '';
  if (user.role === 'player') {
    params.push(user.sub);
    filtroUsuario = 'AND id_usuario = $2';
  }
  const { rows } = await query(
    `UPDATE reserva SET estado = 'cancelada', bloqueo_expira_en = NULL
     WHERE codigo = $1 ${filtroUsuario} AND estado IN ('pendiente_pago', 'confirmada')
     RETURNING *`,
    params
  );
  if (!rows[0]) throw new HttpError(409, 'La reserva no existe o ya no se puede cancelar.');
  broadcast('reserva', { codigo, fecha: rows[0].fecha, estado: 'cancelada' });
  return mapReserva(rows[0]);
}

export async function misReservas(user) {
  await expireHolds();
  const { rows } = await query(
    `SELECT * FROM reserva WHERE id_usuario = $1 AND estado <> 'expirada'
     ORDER BY fecha DESC, hora_inicio DESC LIMIT 50`,
    [user.sub]
  );
  return rows.map(mapReserva);
}

export async function reservasPorFecha(fecha) {
  await expireHolds();
  const { rows } = await query(
    `SELECT r.*, u.nombre AS usuario_nombre, u.correo AS usuario_correo
     FROM reserva r JOIN usuario u ON u.id_usuario = r.id_usuario
     WHERE r.fecha = $1 AND r.estado <> 'expirada'
     ORDER BY r.hora_inicio`,
    [fecha]
  );
  return rows.map(mapReserva);
}

export async function getReservaPropia(user, codigo) {
  const { rows } = await query(`SELECT * FROM reserva WHERE codigo = $1 AND id_usuario = $2`, [codigo, user.sub]);
  if (!rows[0]) throw new HttpError(404, 'Reserva no encontrada.');
  return mapReserva(rows[0]);
}

// ---------------------------------------------------------------------------
// Validación del ticket QR en el acceso
// ---------------------------------------------------------------------------
async function registrarEvento(idCancha, idReserva, resultado, motivo, latencia) {
  const { rows } = await query(
    `INSERT INTO evento_acceso (id_cancha, id_reserva, resultado, motivo, latencia_validacion_ms)
     VALUES ($1, $2, $3, $4, $5) RETURNING id_evento, fecha_hora`,
    [idCancha, idReserva, resultado, motivo, latencia]
  );
  return rows[0];
}

const MOTIVOS = {
  qr_invalido: 'El código no es un ticket válido de CanCha Smart.',
  no_existe: 'No existe una reserva con ese código.',
  no_pagada: 'La reserva no está pagada.',
  cancelada: 'La reserva fue cancelada.',
  anticipado: 'Aún no comienza el horario de ingreso.',
  vencido: 'El horario de la reserva ya terminó.',
  otra_fecha: 'El ticket corresponde a otro día.',
};

let lightsAutoOffTimer = null;

function scheduleLightsAutoOff(idCancha, idReserva) {
  if (lightsAutoOffTimer) clearTimeout(lightsAutoOffTimer);
  const sec = Number(config.lightsAutoOffSec || 0);
  if (sec <= 0) return;
  lightsAutoOffTimer = setTimeout(async () => {
    lightsAutoOffTimer = null;
    try {
      await Promise.all([
        sendCommand({ idCancha, tipo: 'luces', accion: 'apagar', origen: 'fin_reserva', idReserva }),
        sendCommand({
          idCancha,
          tipo: 'puerta',
          accion: 'abrir',
          origen: 'fin_reserva',
          idReserva,
          extra: { cierreAutoSeg: config.doorAutoCloseSec },
        }),
      ]);
    } catch (e) {
      console.error('[IOT] Error apagando luces y abriendo puerta de salida:', e.message);
    }
  }, sec * 1000);
}

export async function validarAcceso(token, user) {
  const t0 = Date.now();
  const cancha = await getCancha();
  const rechazar = async (motivo, idReserva = null, extra = {}) => {
    const latencia = Date.now() - t0;
    const ev = await registrarEvento(cancha.id, idReserva, 'rechazado', motivo, latencia);
    const out = { autorizado: false, motivo, mensaje: MOTIVOS[motivo], latenciaValidacionMs: latencia, ...extra };
    broadcast('acceso', { ...out, fechaHora: ev.fecha_hora }, { onlyStaff: true });
    return out;
  };

  const parsed = parseQrToken(token);
  if (!parsed) return rechazar('qr_invalido');

  const { rows } = await query(`SELECT * FROM reserva WHERE codigo = $1`, [parsed.codigo]);
  const r = rows[0];
  if (!r) return rechazar('no_existe');
  const info = { codigo: r.codigo, horaInicio: r.hora_inicio.slice(0, 5), horaFin: r.hora_fin.slice(0, 5), fecha: r.fecha };
  if (r.estado === 'cancelada' || r.estado === 'expirada') return rechazar('cancelada', r.id_reserva, info);
  if (r.estado === 'pendiente_pago') return rechazar('no_pagada', r.id_reserva, info);
  if (r.fecha !== todayIso()) return rechazar(r.fecha < todayIso() ? 'vencido' : 'otra_fecha', r.id_reserva, info);

  const ahora = new Date();
  const desde = new Date(localDateTime(r.fecha, r.hora_inicio).getTime() - cancha.tarifa.toleranciaIngresoMin * 60000);
  const hasta = localDateTime(r.fecha, r.hora_fin);
  if (ahora < desde) return rechazar('anticipado', r.id_reserva, { ...info, ingresoDesde: fromMinutes(desde.getHours() * 60 + desde.getMinutes()) });
  if (ahora >= hasta || ['finalizada', 'no_asistio'].includes(r.estado)) return rechazar('vencido', r.id_reserva, info);

  // Primer ingreso: confirmada -> en_curso. Si ya estaba en curso es un reingreso
  // del mismo grupo dentro de su horario (se permite y se registra).
  const upd = await query(
    `UPDATE reserva SET estado = 'en_curso', ingreso_en = NOW()
     WHERE id_reserva = $1 AND estado = 'confirmada' RETURNING id_reserva`,
    [r.id_reserva]
  );
  const motivo = upd.rowCount ? 'ingreso' : 'reingreso';
  const latencia = Date.now() - t0;
  const ev = await registrarEvento(cancha.id, r.id_reserva, 'autorizado', motivo, latencia);
  broadcast('reserva', { codigo: r.codigo, estado: 'en_curso' });

  // Órdenes al recinto por MQTT: abrir puerta y encender luces.
  const [puerta, luces] = await Promise.all([
    sendCommand({ idCancha: cancha.id, tipo: 'puerta', accion: 'abrir', origen: 'validacion_qr', idReserva: r.id_reserva, idUsuario: user?.sub, extra: { reserva: r.codigo, cierreAutoSeg: config.doorAutoCloseSec } }),
    sendCommand({ idCancha: cancha.id, tipo: 'luces', accion: 'encender', origen: 'validacion_qr', idReserva: r.id_reserva, idUsuario: user?.sub, extra: { reserva: r.codigo } }),
  ]);
  scheduleLightsAutoOff(cancha.id, r.id_reserva);

  const out = {
    autorizado: true,
    motivo,
    mensaje: motivo === 'ingreso' ? 'Acceso autorizado. ¡Buen partido!' : 'Reingreso autorizado dentro del horario.',
    ...info,
    latenciaValidacionMs: latencia,
    puerta,
    luces,
  };
  broadcast('acceso', { ...out, fechaHora: ev.fecha_hora }, { onlyStaff: true });
  return out;
}

// ---------------------------------------------------------------------------
// Modo sin conexión (caída de internet en el recinto)
// 1) Mientras hay conexión, el lector descarga la lista de reservas pagadas de
//    hoy y mañana. La lista NO trae los QR: trae su huella SHA-256, así una
//    tablet perdida no entrega tickets válidos.
// 2) Sin conexión, el lector calcula la huella del QR leído, la busca en la
//    lista y revisa el horario con el reloj del equipo. Guarda cada lectura.
// 3) Al volver la conexión, envía las lecturas y el servidor las registra
//    (origen 'offline'), sin duplicar, y corrige el estado de las reservas.
// ---------------------------------------------------------------------------
const sha256 = (txt) => crypto.createHash('sha256').update(txt).digest('hex');

export async function listaOffline() {
  const cancha = await getCancha();
  const hoy = todayIso();
  const manana = addDaysIso(hoy, 1);
  const { rows } = await query(
    `SELECT codigo, fecha, hora_inicio, hora_fin, estado FROM reserva
     WHERE id_cancha = $1 AND fecha IN ($2, $3) AND estado IN ('confirmada', 'en_curso')
     ORDER BY fecha, hora_inicio`,
    [cancha.id, hoy, manana]
  );
  return {
    version: 1,
    generadaEn: new Date().toISOString(),
    validaHasta: manana,
    toleranciaIngresoMin: cancha.tarifa.toleranciaIngresoMin,
    cancha: cancha.nombre,
    entradas: rows.map((r) => ({
      huella: sha256(signQrToken(r.codigo)),
      codigo: r.codigo,
      fecha: r.fecha,
      horaInicio: r.hora_inicio.slice(0, 5),
      horaFin: r.hora_fin.slice(0, 5),
      yaIngreso: r.estado === 'en_curso',
    })),
  };
}

const MOTIVOS_OFFLINE = new Set(['ingreso', 'reingreso', 'no_en_lista', 'qr_invalido', 'anticipado', 'vencido', 'otra_fecha']);

export async function sincronizarOffline(eventos, user) {
  if (!Array.isArray(eventos)) throw new HttpError(400, 'Se esperaba una lista de eventos.');
  if (eventos.length > 500) throw new HttpError(400, 'Máximo 500 eventos por envío.');
  const cancha = await getCancha();
  let registrados = 0;
  let duplicados = 0;
  let corregidos = 0;
  for (const ev of eventos) {
    const id = String(ev?.id || '').slice(0, 64);
    const fechaHora = new Date(ev?.fechaHora);
    if (!id || Number.isNaN(fechaHora.getTime())) continue;
    // El servidor vuelve a revisar la firma: un ingreso "autorizado" con un QR
    // falso queda registrado como rechazado e inconsistente.
    const parsed = parseQrToken(ev.token);
    let resultado = ev.autorizado ? 'autorizado' : 'rechazado';
    let motivo = MOTIVOS_OFFLINE.has(ev.motivo) ? ev.motivo : 'no_en_lista';
    let reserva = null;
    if (parsed) {
      const { rows } = await query(`SELECT * FROM reserva WHERE codigo = $1`, [parsed.codigo]);
      reserva = rows[0] || null;
    }
    // Un ingreso autorizado debe corresponder al día de la reserva.
    if (resultado === 'autorizado' && (!parsed || !reserva || reserva.fecha !== todayIso(fechaHora))) {
      resultado = 'rechazado';
      motivo = 'offline_inconsistente';
    }
    const ins = await query(
      `INSERT INTO evento_acceso (id_cancha, id_reserva, resultado, motivo, latencia_validacion_ms, fecha_hora, origen, id_offline)
       VALUES ($1, $2, $3, $4, $5, $6, 'offline', $7)
       ON CONFLICT (id_offline) WHERE id_offline IS NOT NULL DO NOTHING
       RETURNING id_evento`,
      [cancha.id, reserva?.id_reserva ?? null, resultado, motivo, Number.isFinite(ev.latenciaMs) ? Math.round(ev.latenciaMs) : null, fechaHora, id]
    );
    if (!ins.rowCount) { duplicados += 1; continue; }
    registrados += 1;
    if (resultado === 'autorizado' && reserva) {
      // El grupo sí entró: la reserva no puede quedar como "no asistió".
      const terminada = new Date() >= localDateTime(reserva.fecha, reserva.hora_fin);
      const upd = await query(
        `UPDATE reserva SET estado = $2, ingreso_en = COALESCE(ingreso_en, $3)
         WHERE id_reserva = $1 AND estado IN ('confirmada', 'no_asistio') RETURNING codigo, estado`,
        [reserva.id_reserva, terminada ? 'finalizada' : 'en_curso', fechaHora]
      );
      if (upd.rowCount) {
        corregidos += 1;
        broadcast('reserva', { codigo: upd.rows[0].codigo, estado: upd.rows[0].estado });
      }
    }
  }
  if (registrados) broadcast('acceso', { sincronizacion: true, registrados, usuario: user?.email }, { onlyStaff: true });
  return { recibidos: eventos.length, registrados, duplicados, reservasCorregidas: corregidos };
}

// ---------------------------------------------------------------------------
// Control manual del dueño / funcionario (respaldo)
// ---------------------------------------------------------------------------
const ACCIONES_MANUALES = {
  abrir: { tipo: 'puerta', accion: 'abrir' },
  cerrar: { tipo: 'puerta', accion: 'cerrar' },
  luces_on: { tipo: 'luces', accion: 'encender' },
  luces_off: { tipo: 'luces', accion: 'apagar' },
};

export async function comandoManual(user, accion) {
  const def = ACCIONES_MANUALES[accion];
  if (!def) throw new HttpError(400, 'Acción no permitida.');
  if (def.tipo === 'luces' && lightsAutoOffTimer) {
    clearTimeout(lightsAutoOffTimer);
    lightsAutoOffTimer = null;
  }
  const cancha = await getCancha();
  const extra = def.tipo === 'puerta' && def.accion === 'abrir' ? { cierreAutoSeg: config.doorAutoCloseSec } : {};
  return sendCommand({ idCancha: cancha.id, ...def, origen: 'manual', idUsuario: user.sub, extra });
}

// ---------------------------------------------------------------------------
// Registro de eventos e indicadores
// ---------------------------------------------------------------------------
export async function getEventos(limite = 40) {
  const lim = Math.min(Number(limite) || 40, 200);
  const { rows: accesos } = await query(
    `SELECT e.fecha_hora, e.resultado, e.motivo, e.latencia_validacion_ms, e.origen, r.codigo
     FROM evento_acceso e LEFT JOIN reserva r ON r.id_reserva = e.id_reserva
     ORDER BY e.fecha_hora DESC LIMIT $1`,
    [lim]
  );
  const { rows: comandos } = await query(
    `SELECT c.enviado_en, c.topico, c.accion, c.origen, c.ack_dispositivo, c.latencia_ms, r.codigo
     FROM comando_iot c LEFT JOIN reserva r ON r.id_reserva = c.id_reserva
     ORDER BY c.enviado_en DESC LIMIT $1`,
    [lim]
  );
  return { accesos, comandos };
}

export async function getResumen(fecha) {
  const cancha = await getCancha();
  const totalBloques = buildBlocks(cancha).length;
  const { rows } = await query(
    `SELECT
       COUNT(*) FILTER (WHERE estado IN ('confirmada','en_curso','finalizada','no_asistio'))::int AS reservas,
       COUNT(*) FILTER (WHERE estado = 'no_asistio')::int AS no_asistio,
       COUNT(*) FILTER (WHERE estado = 'cancelada')::int AS canceladas,
       COALESCE(SUM(precio) FILTER (WHERE estado IN ('confirmada','en_curso','finalizada','no_asistio')), 0)::int AS ingresos,
       COUNT(*) FILTER (WHERE estado IN ('confirmada','en_curso','finalizada','no_asistio') AND tipo_tarifa = 'punta')::int AS punta,
       COUNT(*) FILTER (WHERE estado IN ('confirmada','en_curso','finalizada','no_asistio') AND tipo_tarifa = 'valle')::int AS valle
     FROM reserva WHERE id_cancha = $1 AND fecha = $2`,
    [cancha.id, fecha]
  );
  const { rows: lat } = await query(
    `SELECT ROUND(AVG(latencia_ms))::int AS prom, MAX(latencia_ms) AS max, COUNT(*)::int AS n,
            COUNT(*) FILTER (WHERE latencia_ms IS NULL)::int AS sin_ack
     FROM comando_iot WHERE id_cancha = $1 AND enviado_en::date = $2::date`,
    [cancha.id, fecha]
  );
  const { rows: acc } = await query(
    `SELECT COUNT(*) FILTER (WHERE resultado = 'autorizado')::int AS autorizados,
            COUNT(*) FILTER (WHERE resultado = 'rechazado')::int AS rechazados,
            ROUND(AVG(latencia_validacion_ms))::int AS validacion_prom_ms
     FROM evento_acceso WHERE id_cancha = $1 AND fecha_hora::date = $2::date`,
    [cancha.id, fecha]
  );
  const s = rows[0];
  return {
    fecha,
    totalBloques,
    reservas: s.reservas,
    ocupacionPct: Math.round((s.reservas / totalBloques) * 100),
    ingresos: s.ingresos,
    reservasPunta: s.punta,
    reservasValle: s.valle,
    noAsistio: s.no_asistio,
    canceladas: s.canceladas,
    accesos: acc[0],
    comandos: { enviados: lat[0].n, sinConfirmar: lat[0].sin_ack, latenciaPromMs: lat[0].prom, latenciaMaxMs: lat[0].max },
  };
}
