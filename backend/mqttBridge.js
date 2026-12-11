import crypto from 'node:crypto';
import fs from 'node:fs';
import mqtt from 'mqtt';
import { config } from './config.js';
import { query } from './db.js';
import { broadcast } from './events.js';

// -------------------------------------------------------------------------
// Tópicos MQTT (una cancha = un id numérico):
//   cancha/{id}/cmd/puerta        API -> dispositivos  {id, accion:'abrir'|'cerrar', cierreAutoSeg, reserva}
//   cancha/{id}/cmd/luces         API -> dispositivos  {id, accion:'encender'|'apagar', reserva}
//   cancha/{id}/ack               dispositivo -> API   {id, dispositivo, ok}
//   cancha/{id}/estado/{disp}     dispositivo -> API   {puerta, luces, tipo}  (retenido)
//   cancha/{id}/online/{disp}     dispositivo -> API   "1" | "0"              (retenido, LWT)
// -------------------------------------------------------------------------

let client = null;
let connected = false;
const pendingAcks = new Map(); // id_comando -> { resolve, sentAt, timer }
const deviceCache = new Map(); // codigo -> { codigo, idCancha, enLinea, estado, vistoEn }

export function mqttStatus() {
  return { connected, url: config.mqtt.url };
}

export function getDevices(idCancha) {
  return [...deviceCache.values()].filter((d) => !idCancha || d.idCancha === idCancha);
}

async function upsertDevice(idCancha, codigo, patch) {
  const prev = deviceCache.get(codigo) || { codigo, idCancha, enLinea: false, estado: null, tipo: null };
  const next = { ...prev, ...patch, idCancha, vistoEn: new Date().toISOString() };
  if (!next.tipo) next.tipo = codigo.startsWith('GEMELO') ? 'GEMELO_DIGITAL' : 'ESP32';
  deviceCache.set(codigo, next);
  await query(
    `INSERT INTO dispositivo (id_cancha, codigo, tipo, en_linea, ultimo_estado, visto_en)
     VALUES ($1, $2, $3, $4, $5, NOW())
     ON CONFLICT (codigo) DO UPDATE SET en_linea = $4, ultimo_estado = COALESCE($5, dispositivo.ultimo_estado), visto_en = NOW()`,
    [idCancha, codigo, next.tipo, next.enLinea, next.estado ? JSON.stringify(next.estado) : null]
  ).catch((e) => console.error('[MQTT] No se pudo guardar el dispositivo:', e.message));
  broadcast('dispositivo', next);
}

async function onMessage(topic, payloadBuf) {
  const parts = topic.split('/');
  const idCancha = Number(parts[1]);
  const kind = parts[2];
  const text = payloadBuf.toString();

  if (kind === 'online' && parts[3]) {
    await upsertDevice(idCancha, parts[3], { enLinea: text === '1' });
    return;
  }

  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return; // se ignoran mensajes que no son JSON
  }

  if (kind === 'estado' && parts[3]) {
    await upsertDevice(idCancha, parts[3], { enLinea: true, estado: data, tipo: data.tipo || null });
    return;
  }

  if (kind === 'ack' && data.id) {
    const pending = pendingAcks.get(data.id);
    const latencia = pending ? Date.now() - pending.sentAt : null;
    // Solo cuenta el primer ack de cada comando.
    const res = await query(
      `UPDATE comando_iot SET ack_en = NOW(), ack_dispositivo = $2, latencia_ms = $3
       WHERE id_comando = $1 AND ack_en IS NULL RETURNING id_comando, accion`,
      [data.id, String(data.dispositivo || 'desconocido'), latencia]
    );
    if (pending) {
      clearTimeout(pending.timer);
      pendingAcks.delete(data.id);
      pending.resolve({ ok: true, dispositivo: data.dispositivo, latenciaMs: latencia });
    }
    if (res.rowCount) {
      broadcast('comando', { id: data.id, accion: res.rows[0].accion, dispositivo: data.dispositivo, latenciaMs: latencia }, { onlyStaff: true });
    }
  }
}

export function connectMqtt() {
  client = mqtt.connect(config.mqtt.url, {
    clientId: `cancha-api-${crypto.randomBytes(3).toString('hex')}`,
    username: config.mqtt.username,
    password: config.mqtt.password,
    reconnectPeriod: 3000,
    // Para un broker con TLS (mqtts://) se puede indicar el certificado de la CA:
    ca: process.env.MQTT_CA_FILE ? fs.readFileSync(process.env.MQTT_CA_FILE) : undefined,
  });

  client.on('connect', () => {
    connected = true;
    console.log(`[MQTT] Conectado a ${config.mqtt.url}`);
    client.subscribe(['cancha/+/ack', 'cancha/+/estado/+', 'cancha/+/online/+'], { qos: 1 });
  });
  client.on('close', () => {
    if (connected) console.log('[MQTT] Conexión cerrada, reintentando...');
    connected = false;
  });
  client.on('error', (err) => console.error('[MQTT] Error:', err.message));
  client.on('message', (topic, payload) => {
    onMessage(topic, payload).catch((e) => console.error('[MQTT] Error procesando mensaje:', e.message));
  });
}

/**
 * Publica una orden y espera el ack del primer dispositivo que la ejecute.
 * Devuelve { idComando, ok, dispositivo, latenciaMs } o ok:false si nadie confirma.
 */
export async function sendCommand({ idCancha, tipo, accion, origen, idReserva = null, idUsuario = null, extra = {} }) {
  const idComando = crypto.randomUUID();
  const topic = `cancha/${idCancha}/cmd/${tipo}`;
  await query(
    `INSERT INTO comando_iot (id_comando, id_cancha, topico, accion, origen, id_reserva, id_usuario)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [idComando, idCancha, topic, accion, origen, idReserva, idUsuario]
  );

  if (!client || !connected) {
    return { idComando, ok: false, error: 'Broker MQTT no disponible' };
  }

  const payload = JSON.stringify({ id: idComando, accion, ts: Date.now(), ...extra });
  const ackPromise = new Promise((resolve) => {
    const timer = setTimeout(() => {
      pendingAcks.delete(idComando);
      resolve({ ok: false, error: 'Ningún dispositivo confirmó la orden' });
    }, config.mqtt.ackTimeoutMs);
    pendingAcks.set(idComando, { resolve, sentAt: Date.now(), timer });
  });
  client.publish(topic, payload, { qos: 1 });
  const result = await ackPromise;
  return { idComando, ...result };
}
