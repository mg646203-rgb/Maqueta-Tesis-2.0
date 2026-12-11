-- =====================================================================
-- CanCha Smart-Complex · Modelo de datos PostgreSQL 16
-- Modalidad A: un único cliente (recinto piloto del Dueño X).
-- El script es idempotente: la API lo ejecuta al iniciar.
-- =====================================================================

CREATE TABLE IF NOT EXISTS recinto (
  id_recinto   SERIAL PRIMARY KEY,
  nombre       VARCHAR(120) NOT NULL,
  direccion    VARCHAR(200),
  comuna       VARCHAR(80)  NOT NULL DEFAULT 'Chillán',
  creado_en    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS cancha (
  id_cancha            SERIAL PRIMARY KEY,
  id_recinto           INTEGER      NOT NULL REFERENCES recinto(id_recinto) ON DELETE CASCADE,
  nombre               VARCHAR(120) NOT NULL,
  superficie           VARCHAR(80)  NOT NULL DEFAULT 'Pasto sintético',
  dimensiones          VARCHAR(40)  NOT NULL DEFAULT '30 m x 45 m',
  potencia_luz_kw      NUMERIC(5,2) NOT NULL DEFAULT 0.50,
  hora_apertura        TIME         NOT NULL DEFAULT '08:00',
  hora_cierre          TIME         NOT NULL DEFAULT '23:00',
  duracion_bloque_min  SMALLINT     NOT NULL DEFAULT 60 CHECK (duracion_bloque_min BETWEEN 30 AND 180),
  activa               BOOLEAN      NOT NULL DEFAULT TRUE,
  CONSTRAINT chk_cancha_horario CHECK (hora_apertura < hora_cierre)
);

-- Tarifa configurable por el dueño (valle / punta) y tolerancia de ingreso.
CREATE TABLE IF NOT EXISTS regla_precio (
  id_regla                SERIAL PRIMARY KEY,
  id_cancha               INTEGER  NOT NULL REFERENCES cancha(id_cancha) ON DELETE CASCADE,
  precio_valle            INTEGER  NOT NULL,
  precio_punta            INTEGER  NOT NULL,
  hora_inicio_punta       TIME     NOT NULL DEFAULT '17:00',
  tolerancia_ingreso_min  SMALLINT NOT NULL DEFAULT 15 CHECK (tolerancia_ingreso_min BETWEEN 0 AND 60),
  vigente_desde           TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_regla_precio CHECK (precio_valle > 0 AND precio_punta >= precio_valle)
);

CREATE TABLE IF NOT EXISTS usuario (
  id_usuario           SERIAL PRIMARY KEY,
  nombre               VARCHAR(120) NOT NULL,
  correo               VARCHAR(160) NOT NULL UNIQUE,
  telefono             VARCHAR(32),
  password_hash        TEXT         NOT NULL,
  rol                  VARCHAR(10)  NOT NULL DEFAULT 'player' CHECK (rol IN ('player', 'staff', 'owner')),
  totp_secreto         TEXT,
  consentimiento_legal BOOLEAN      NOT NULL DEFAULT FALSE,
  intentos_fallidos    SMALLINT     NOT NULL DEFAULT 0,
  bloqueado_hasta      TIMESTAMPTZ,
  creado_en            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reserva (
  id_reserva         SERIAL PRIMARY KEY,
  codigo             VARCHAR(20)  NOT NULL UNIQUE,
  id_cancha          INTEGER      NOT NULL REFERENCES cancha(id_cancha),
  id_usuario         INTEGER      NOT NULL REFERENCES usuario(id_usuario),
  fecha              DATE         NOT NULL,
  hora_inicio        TIME         NOT NULL,
  hora_fin           TIME         NOT NULL,
  precio             INTEGER      NOT NULL CHECK (precio > 0),
  tipo_tarifa        VARCHAR(6)   NOT NULL CHECK (tipo_tarifa IN ('valle', 'punta')),
  estado             VARCHAR(16)  NOT NULL CHECK (estado IN (
                       'pendiente_pago', 'confirmada', 'en_curso', 'finalizada',
                       'cancelada', 'expirada', 'no_asistio')),
  bloqueo_expira_en  TIMESTAMPTZ,
  ingreso_en         TIMESTAMPTZ,
  creado_en          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_reserva_horas CHECK (hora_inicio < hora_fin)
);

-- Control de concurrencia (CP-01): un mismo bloque no puede tener dos reservas
-- vigentes. Lo garantiza PostgreSQL con un índice único parcial, por lo que dos
-- solicitudes simultáneas nunca pueden confirmarse a la vez (reemplaza a Redis).
CREATE UNIQUE INDEX IF NOT EXISTS uq_reserva_bloque_vigente
  ON reserva (id_cancha, fecha, hora_inicio)
  WHERE estado IN ('pendiente_pago', 'confirmada', 'en_curso', 'finalizada', 'no_asistio');

CREATE INDEX IF NOT EXISTS ix_reserva_fecha ON reserva (fecha);
CREATE INDEX IF NOT EXISTS ix_reserva_usuario ON reserva (id_usuario);

CREATE TABLE IF NOT EXISTS pago (
  id_pago      SERIAL PRIMARY KEY,
  id_reserva   INTEGER     NOT NULL REFERENCES reserva(id_reserva) ON DELETE CASCADE,
  monto        INTEGER     NOT NULL CHECK (monto > 0),
  estado       VARCHAR(10) NOT NULL CHECK (estado IN ('aprobado', 'rechazado')),
  medio        VARCHAR(40) NOT NULL DEFAULT 'pasarela_simulada',
  referencia   VARCHAR(60) NOT NULL,
  creado_en    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Dispositivos que obedecen los comandos MQTT de una cancha
-- (ESP32 físico y/o gemelo digital 3D).
CREATE TABLE IF NOT EXISTS dispositivo (
  id_dispositivo  SERIAL PRIMARY KEY,
  id_cancha       INTEGER     NOT NULL REFERENCES cancha(id_cancha) ON DELETE CASCADE,
  codigo          VARCHAR(64) NOT NULL UNIQUE,
  tipo            VARCHAR(20) NOT NULL CHECK (tipo IN ('ESP32', 'GEMELO_DIGITAL')),
  en_linea        BOOLEAN     NOT NULL DEFAULT FALSE,
  ultimo_estado   JSONB,
  visto_en        TIMESTAMPTZ
);

-- Cada orden publicada por MQTT y su confirmación (ack) del dispositivo.
CREATE TABLE IF NOT EXISTS comando_iot (
  id_comando        VARCHAR(36) PRIMARY KEY,
  id_cancha         INTEGER     NOT NULL REFERENCES cancha(id_cancha),
  topico            VARCHAR(120) NOT NULL,
  accion            VARCHAR(20) NOT NULL,
  origen            VARCHAR(20) NOT NULL CHECK (origen IN ('validacion_qr', 'manual', 'fin_reserva')),
  id_reserva        INTEGER     REFERENCES reserva(id_reserva),
  id_usuario        INTEGER     REFERENCES usuario(id_usuario),
  enviado_en        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ack_en            TIMESTAMPTZ,
  ack_dispositivo   VARCHAR(64),
  latencia_ms       INTEGER
);

-- Cada lectura de QR en el acceso (autorizada o rechazada).
CREATE TABLE IF NOT EXISTS evento_acceso (
  id_evento               SERIAL PRIMARY KEY,
  id_cancha               INTEGER     NOT NULL REFERENCES cancha(id_cancha),
  id_reserva              INTEGER     REFERENCES reserva(id_reserva),
  resultado               VARCHAR(12) NOT NULL CHECK (resultado IN ('autorizado', 'rechazado')),
  motivo                  VARCHAR(40) NOT NULL,
  latencia_validacion_ms  INTEGER,
  fecha_hora              TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Modo sin conexión: origen de cada evento y clave para no duplicar al sincronizar.
ALTER TABLE evento_acceso ADD COLUMN IF NOT EXISTS origen VARCHAR(10) NOT NULL DEFAULT 'online';
ALTER TABLE evento_acceso ADD COLUMN IF NOT EXISTS id_offline VARCHAR(64);
CREATE UNIQUE INDEX IF NOT EXISTS uq_evento_offline ON evento_acceso (id_offline) WHERE id_offline IS NOT NULL;

CREATE TABLE IF NOT EXISTS incidencia (
  id_incidencia  SERIAL PRIMARY KEY,
  id_cancha      INTEGER      NOT NULL REFERENCES cancha(id_cancha) ON DELETE CASCADE,
  severidad      VARCHAR(8)   NOT NULL CHECK (severidad IN ('Crítica', 'Alta', 'Media', 'Baja')),
  titulo         VARCHAR(160) NOT NULL,
  descripcion    TEXT         NOT NULL,
  estado         VARCHAR(12)  NOT NULL DEFAULT 'Abierta' CHECK (estado IN ('Abierta', 'Resuelta')),
  id_usuario     INTEGER      REFERENCES usuario(id_usuario),
  creado_en      TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);
