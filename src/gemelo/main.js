// Gemelo digital como dispositivo IoT: se conecta al broker MQTT por WebSockets,
// obedece las órdenes que publica la API y confirma cada una con un ack.
// Usa exactamente los mismos tópicos que el firmware del ESP32.
import mqtt from 'mqtt';
import { createScene } from './scene.js';

const CANCHA_ID = import.meta.env.VITE_CANCHA_ID || '1';
const DEVICE_ID = 'GEMELO-3D';
// Por defecto el broker se alcanza por el mismo origen de la web (proxy /mqtt de Vite).
const BROKER_URL = import.meta.env.VITE_MQTT_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/mqtt`;
const MQTT_USER = import.meta.env.VITE_MQTT_GEMELO_USER || 'gemelo';
const MQTT_PASS = import.meta.env.VITE_MQTT_GEMELO_PASSWORD || 'gemelo_dev_pass';

const T = {
  cmd: `cancha/${CANCHA_ID}/cmd/#`,
  ack: `cancha/${CANCHA_ID}/ack`,
  estado: `cancha/${CANCHA_ID}/estado/${DEVICE_ID}`,
  online: `cancha/${CANCHA_ID}/online/${DEVICE_ID}`,
};

const $ = (s) => document.querySelector(s);
const view = createScene($('#scene'));
$('#camAerial').onclick = () => view.cameraTo([0, 34, 22], [0, 0, 0]);
$('#camField').onclick = () => view.cameraTo([23, 17, 25], [0, 0, 0]);
$('#camAccess').onclick = () => view.cameraTo([-27, 11, 15], [-16, 0, 8]);
$('#brokerUrl').textContent = BROKER_URL;
$('#deviceId').textContent = DEVICE_ID;
$('#subTopic').textContent = T.cmd;

const state = { puerta: 'cerrada', luces: 'off', reserva: null };
let cmdCount = 0;
let autoCloseTimer = null;

function log(text, cls = '') {
  const d = document.createElement('div');
  d.className = cls;
  d.textContent = `[${new Date().toLocaleTimeString('es-CL')}] ${text}`;
  $('#log').prepend(d);
  while ($('#log').children.length > 150) $('#log').lastChild.remove();
}

let toastTimer = null;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

function render() {
  $('#doorState').textContent = state.puerta === 'abierta' ? 'ABIERTA' : 'CERRADA';
  $('#lightState').textContent = state.luces === 'on' ? 'ENCENDIDA' : 'APAGADA';
  $('#resState').textContent = state.reserva || '—';
  $('#cmdCount').textContent = cmdCount;
  if (state.luces === 'on' && state.reserva) view.setScoreboard(`EN JUEGO · ${state.reserva}`, '#53c9e8');
  else if (state.luces === 'on') view.setScoreboard('ILUMINACIÓN MANUAL', '#f0c64b');
  else view.setScoreboard('CANCHA DISPONIBLE', '#91a8b5');
}

const client = mqtt.connect(BROKER_URL, {
  clientId: `${DEVICE_ID}-${Math.random().toString(16).slice(2, 8)}`,
  username: MQTT_USER,
  password: MQTT_PASS,
  reconnectPeriod: 3000,
  // Si el gemelo se desconecta, el broker avisa a la API automáticamente.
  will: { topic: T.online, payload: '0', retain: true, qos: 1 },
});

function publishState() {
  client.publish(T.estado, JSON.stringify({ ...state, tipo: 'GEMELO_DIGITAL', ts: Date.now() }), { retain: true, qos: 1 });
}

function setConn(ok, text) {
  $('#connDot').classList.toggle('on', ok);
  $('#connText').textContent = text;
}

client.on('connect', () => {
  setConn(true, 'Conectado al broker MQTT');
  log(`Conectado a ${BROKER_URL}`, 'out');
  client.subscribe(T.cmd, { qos: 1 });
  client.publish(T.online, '1', { retain: true, qos: 1 });
  publishState();
});
client.on('reconnect', () => setConn(false, 'Reconectando…'));
client.on('offline', () => setConn(false, 'Sin conexión con el broker'));
client.on('error', (err) => {
  setConn(false, 'Error de conexión');
  log(`Error MQTT: ${err.message}`, 'err');
});

function abrirPuerta(cierreAutoSeg) {
  state.puerta = 'abierta';
  view.setDoor(true);
  clearTimeout(autoCloseTimer);
  if (cierreAutoSeg > 0) {
    autoCloseTimer = setTimeout(() => {
      state.puerta = 'cerrada';
      view.setDoor(false);
      log('Cierre automático de la puerta');
      render();
      publishState();
    }, cierreAutoSeg * 1000);
  }
}

client.on('message', (topic, payload) => {
  let cmd;
  try {
    cmd = JSON.parse(payload.toString());
  } catch {
    log(`Mensaje no válido en ${topic}`, 'err');
    return;
  }
  cmdCount += 1;
  const tipo = topic.split('/').pop();
  log(`← ${topic} ${cmd.accion}${cmd.reserva ? ` (${cmd.reserva})` : ''}`, 'in');

  let ok = true;
  if (tipo === 'puerta' && cmd.accion === 'abrir') {
    abrirPuerta(Number(cmd.cierreAutoSeg || 0));
    view.flashReader(0x45d483);
    toast(cmd.reserva ? `QR ${cmd.reserva} validado · Puerta abierta` : 'Apertura manual de la puerta');
  } else if (tipo === 'puerta' && cmd.accion === 'cerrar') {
    clearTimeout(autoCloseTimer);
    state.puerta = 'cerrada';
    view.setDoor(false);
  } else if (tipo === 'luces' && (cmd.accion === 'encender' || cmd.accion === 'apagar')) {
    const on = cmd.accion === 'encender';
    state.luces = on ? 'on' : 'off';
    state.reserva = on ? cmd.reserva || null : null;
    view.setLights(on);
    if (!on) toast('Turno finalizado · Luces apagadas');
  } else {
    ok = false;
    log(`Acción desconocida: ${tipo}/${cmd.accion}`, 'err');
  }

  // Confirmación (ack) a la API: así se mide la latencia real de cada orden.
  client.publish(T.ack, JSON.stringify({ id: cmd.id, dispositivo: DEVICE_ID, ok }), { qos: 1 });
  log(`→ ${T.ack} ok=${ok}`, 'out');
  render();
  publishState();
});

render();
