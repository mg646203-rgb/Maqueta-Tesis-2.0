// Modo sin conexión del lector QR.
// Mientras hay internet, el lector descarga la lista de reservas pagadas de hoy
// y mañana. La lista no trae los QR, sino su huella SHA-256: si la tablet se
// pierde, no se pueden reconstruir tickets válidos a partir de ella.
// Sin internet, cada QR leído se convierte en huella, se busca en la lista y se
// revisa su horario. Cada lectura queda en una cola que se envía al servidor
// cuando vuelve la conexión.
import { accesoApi } from './api';

const KEY_LISTA = 'cancha_offline_lista';
const KEY_USADOS = 'cancha_offline_usados';
const KEY_COLA = 'cancha_offline_cola';

const leer = (k, def) => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : def;
  } catch {
    return def;
  }
};
const guardar = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    // almacenamiento lleno o bloqueado
  }
};

// ---------- SHA-256 ----------
// Usa la criptografía del navegador; si no está disponible (página sin https),
// usa una implementación propia equivalente.
function sha256Js(texto) {
  const bytes = new TextEncoder().encode(texto);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  const H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
  const len = bytes.length;
  const total = Math.ceil((len + 9) / 64) * 64;
  const buf = new Uint8Array(total);
  buf.set(bytes);
  buf[len] = 0x80;
  const bits = len * 8;
  const view = new DataView(buf.buffer);
  view.setUint32(total - 4, bits >>> 0);
  view.setUint32(total - 8, Math.floor(bits / 2 ** 32));
  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));
  for (let off = 0; off < total; off += 64) {
    for (let i = 0; i < 16; i += 1) W[i] = view.getUint32(off + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
      const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return H.map((x) => x.toString(16).padStart(8, '0')).join('');
}

export async function sha256Hex(texto) {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    try {
      const hash = await window.crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
      return Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, '0')).join('');
    } catch {
      // se usa la versión propia
    }
  }
  return sha256Js(texto);
}

// ---------- Lista ----------
const pad = (n) => String(n).padStart(2, '0');
const hoyLocal = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const aFecha = (fecha, hhmm) => {
  const [y, m, d] = fecha.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm);
};

export async function descargarLista() {
  const lista = await accesoApi.listaOffline();
  guardar(KEY_LISTA, lista);
  return lista;
}

export function getEstadoOffline() {
  const lista = leer(KEY_LISTA, null);
  return {
    hayLista: !!lista,
    entradas: lista?.entradas?.length || 0,
    generadaEn: lista?.generadaEn || null,
    vencida: lista ? lista.validaHasta < hoyLocal() : false,
    pendientes: leer(KEY_COLA, []).length,
  };
}

const MENSAJES = {
  ingreso: 'Acceso autorizado sin conexión. Abra con el pulsador manual.',
  reingreso: 'Reingreso autorizado sin conexión dentro del horario.',
  no_en_lista: 'El QR no está en la lista descargada: puede ser falso, no pagado o una reserva posterior a la última descarga.',
  qr_invalido: 'El código no tiene el formato de un ticket de CanCha Smart.',
  anticipado: 'Todavía no es el horario de esta reserva.',
  vencido: 'El horario de esta reserva ya terminó.',
  otra_fecha: 'Esta reserva es para otro día.',
  sin_lista: 'No hay una lista descargada para validar sin conexión.',
};

// Valida un QR sin internet y deja la lectura en la cola de sincronización.
export async function validarOffline(token) {
  const t0 = performance.now();
  const lista = leer(KEY_LISTA, null);
  const limpio = String(token || '').trim();
  let res;
  if (!lista || lista.validaHasta < hoyLocal()) {
    res = { autorizado: false, motivo: 'sin_lista' };
  } else if (!/^CS1\.[A-Z0-9-]{6,20}\.[A-Za-z0-9_-]{22}$/.test(limpio)) {
    res = { autorizado: false, motivo: 'qr_invalido' };
  } else {
    const huella = await sha256Hex(limpio);
    const e = lista.entradas.find((x) => x.huella === huella);
    if (!e) {
      res = { autorizado: false, motivo: 'no_en_lista' };
    } else {
      const info = { codigo: e.codigo, horaInicio: e.horaInicio, horaFin: e.horaFin, fecha: e.fecha };
      const ahora = new Date();
      const desde = new Date(aFecha(e.fecha, e.horaInicio).getTime() - (lista.toleranciaIngresoMin || 0) * 60000);
      const hasta = aFecha(e.fecha, e.horaFin);
      if (e.fecha !== hoyLocal()) res = { autorizado: false, motivo: e.fecha < hoyLocal() ? 'vencido' : 'otra_fecha', ...info };
      else if (ahora < desde) res = { autorizado: false, motivo: 'anticipado', ...info };
      else if (ahora >= hasta) res = { autorizado: false, motivo: 'vencido', ...info };
      else {
        const usados = leer(KEY_USADOS, {});
        const primera = !e.yaIngreso && !usados[e.codigo];
        usados[e.codigo] = true;
        guardar(KEY_USADOS, usados);
        res = { autorizado: true, motivo: primera ? 'ingreso' : 'reingreso', ...info };
      }
    }
  }
  const latenciaMs = Math.round(performance.now() - t0);
  const evento = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    token: limpio.slice(0, 120),
    autorizado: res.autorizado,
    motivo: res.motivo === 'sin_lista' ? 'no_en_lista' : res.motivo,
    fechaHora: new Date().toISOString(),
    latenciaMs,
  };
  guardar(KEY_COLA, [...leer(KEY_COLA, []), evento]);
  return { ...res, offline: true, mensaje: MENSAJES[res.motivo], latenciaValidacionMs: latenciaMs };
}

// Envía las lecturas guardadas. El servidor ignora las que ya recibió.
export async function sincronizar() {
  const cola = leer(KEY_COLA, []);
  if (!cola.length) return { recibidos: 0, registrados: 0, duplicados: 0, reservasCorregidas: 0 };
  const lote = cola.slice(0, 200);
  const res = await accesoApi.sincronizar(lote);
  const enviados = new Set(lote.map((e) => e.id));
  guardar(KEY_COLA, leer(KEY_COLA, []).filter((e) => !enviados.has(e.id)));
  return res;
}
