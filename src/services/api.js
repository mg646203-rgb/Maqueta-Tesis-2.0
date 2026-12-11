// Cliente de la API REST de CanCha Smart-Complex.
// Toda la información (usuarios, reservas, pagos, accesos) vive en PostgreSQL
// a través de la API; el navegador solo guarda el token de sesión.

// Por defecto la API se usa a través del mismo origen de la web (proxy /api de Vite).
export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '/api/v1';
export const GEMELO_URL = './gemelo.html';

const SESSION_KEY = 'cancha_smart_sesion';

export const ROLE_HOME_ROUTES = {
  player: '/reservar',
  owner: '/panel-dueno',
  staff: '/operacion',
};

export const ROLE_LABELS = {
  player: 'Jugador',
  owner: 'Dueño',
  staff: 'Funcionario',
};

export const ESTADO_RESERVA = {
  pendiente_pago: { label: 'Pendiente de pago', tone: 'warning' },
  confirmada: { label: 'Confirmada', tone: 'ok' },
  en_curso: { label: 'En curso', tone: 'info' },
  finalizada: { label: 'Finalizada', tone: 'muted' },
  cancelada: { label: 'Cancelada', tone: 'danger' },
  expirada: { label: 'Expirada', tone: 'muted' },
  no_asistio: { label: 'No asistió', tone: 'danger' },
};

export function formatClp(amount) {
  return `$${Number(amount || 0).toLocaleString('es-CL')}`;
}

const pad = (n) => String(n).padStart(2, '0');
export function todayIso(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function formatFecha(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-CL', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function formatHora(ts) {
  return new Date(ts).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

// ---------------- Sesión ----------------
export function getStoredSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
  } catch {
    return null;
  }
}

function storeSession(session) {
  try {
    if (session) localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    // almacenamiento no disponible: la sesión dura solo mientras la pestaña esté abierta
  }
}

// ---------------- HTTP ----------------
async function request(method, path, body) {
  const session = getStoredSession();
  let res;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(session?.token ? { Authorization: `Bearer ${session.token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('No se pudo conectar con el servidor. Verifica que la API esté encendida.');
    err.code = 'NETWORK';
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Error ${res.status}`);
    err.status = res.status;
    err.code = data.code;
    if (res.status === 401 && path !== '/auth/login') storeSession(null);
    throw err;
  }
  return data;
}

// ---------------- Autenticación ----------------
export const authApi = {
  async login({ email, password, totpCode }) {
    const session = await request('POST', '/auth/login', { email, password, totpCode: totpCode || undefined });
    storeSession(session);
    return session;
  },
  async register(payload) {
    const session = await request('POST', '/auth/register', payload);
    storeSession(session);
    return session;
  },
  async getCurrentSession() {
    const session = getStoredSession();
    if (!session?.token) return null;
    try {
      const { user } = await request('GET', '/auth/me');
      return { ...session, user };
    } catch (err) {
      if (err.code === 'NETWORK') return session; // sin conexión: se mantiene la sesión local
      return null;
    }
  },
  async logout() {
    storeSession(null);
  },
};

// ---------------- Cancha, reservas y acceso ----------------
export const canchaApi = {
  get: () => request('GET', '/cancha'),
  disponibilidad: (fecha) => request('GET', `/disponibilidad?fecha=${fecha}`),
  actualizarTarifa: (tarifa) => request('PUT', '/cancha/tarifa', tarifa),
};

export const reservasApi = {
  crear: (fecha, horaInicio) => request('POST', '/reservas', { fecha, horaInicio }),
  pagar: (codigo, resultado) => request('POST', `/reservas/${codigo}/pago`, { resultado }),
  cancelar: (codigo) => request('POST', `/reservas/${codigo}/cancelar`),
  mias: () => request('GET', '/reservas/mias'),
  porFecha: (fecha) => request('GET', `/reservas?fecha=${fecha}`),
  qr: (codigo) => request('GET', `/reservas/${codigo}/qr`),
};

export const accesoApi = {
  validar: (token) => request('POST', '/acceso/validar', { token }),
  listaOffline: () => request('GET', '/acceso/lista-offline'),
  sincronizar: (eventos) => request('POST', '/acceso/sincronizar', { eventos }),
};

export const iotApi = {
  dispositivos: () => request('GET', '/dispositivos'),
  comando: (accion) => request('POST', '/dispositivos/comando', { accion }),
  eventos: (limite = 40) => request('GET', `/eventos?limite=${limite}`),
};

export const resumenApi = {
  get: (fecha) => request('GET', `/resumen?fecha=${fecha}`),
  health: () => request('GET', '/health'),
};

// ---------------- Eventos en vivo (SSE) ----------------
// handlers: { dispositivo, acceso, comando, reserva }
export function openLiveStream(handlers) {
  const session = getStoredSession();
  if (!session?.token || typeof EventSource === 'undefined') return () => {};
  const es = new EventSource(`${API_BASE_URL}/stream?token=${encodeURIComponent(session.token)}`);
  Object.entries(handlers).forEach(([type, fn]) => {
    es.addEventListener(type, (ev) => {
      try {
        fn(JSON.parse(ev.data));
      } catch {
        // evento mal formado: se ignora
      }
    });
  });
  return () => es.close();
}
