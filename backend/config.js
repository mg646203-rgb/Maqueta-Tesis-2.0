// Configuración central de la API. Todos los valores se pueden cambiar con
// variables de entorno (ver .env.example).
process.env.TZ = process.env.TZ || 'America/Santiago';

const isProd = process.env.NODE_ENV === 'production';

function required(name, devDefault) {
  const value = process.env[name];
  if (value) return value;
  if (isProd) throw new Error(`Falta la variable de entorno ${name}`);
  return devDefault;
}

export const config = {
  port: Number(process.env.PORT || 4000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://cancha_admin:cancha_dev_pass@localhost:5432/cancha_smart',
  jwtSecret: required('JWT_SECRET', 'dev-jwt-secret-cambiar-en-produccion'),
  qrSecret: required('QR_SECRET', 'dev-qr-secret-cambiar-en-produccion'),
  jwtTtlHours: 12,
  mqtt: {
    url: process.env.MQTT_URL || 'mqtt://localhost:1883',
    username: process.env.MQTT_USER || 'api',
    password: process.env.MQTT_PASSWORD || 'api_dev_pass',
    ackTimeoutMs: 3000,
  },
  // Minutos que dura el bloqueo temporal de un horario mientras se paga.
  holdMinutes: 10,
  // Segundos que la puerta permanece abierta antes de cerrarse sola.
  doorAutoCloseSec: Number(process.env.DOOR_AUTO_CLOSE_SEC || 3),
  // Segundos que las luces permanecen encendidas tras validar QR (demo maqueta).
  lightsAutoOffSec: Number(process.env.LIGHTS_AUTO_OFF_SEC || 10),
  // Días hacia adelante en que se puede reservar.
  maxDaysAhead: 14,
  seed: {
    ownerEmail: process.env.SEED_OWNER_EMAIL || 'dueno@canchasmart.cl',
    ownerPassword: process.env.SEED_OWNER_PASSWORD || 'Dueno2026!',
    ownerTotpSecret: process.env.SEED_OWNER_TOTP_SECRET || '',
    staffEmail: process.env.SEED_STAFF_EMAIL || 'funcionario@canchasmart.cl',
    staffPassword: process.env.SEED_STAFF_PASSWORD || 'Staff2026!',
    playerEmail: process.env.SEED_PLAYER_EMAIL || 'jugador@canchasmart.cl',
    playerPassword: process.env.SEED_PLAYER_PASSWORD || 'Jugador2026!',
  },
};
