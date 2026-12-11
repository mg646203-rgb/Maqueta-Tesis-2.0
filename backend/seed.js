import { config } from './config.js';
import { query } from './db.js';
import { generateTotpSecret, hashPassword, totpUri } from './security.js';

// Crea los datos mínimos del recinto piloto la primera vez que se inicia la API.
// Las tarifas iniciales son las que declaró el dueño en la entrevista
// ($22.000 valle, $28.000 desde las 17:00); él puede cambiarlas desde su panel.
export async function ensureSeedData() {
  const { rows: recintos } = await query('SELECT id_recinto FROM recinto LIMIT 1');
  let idRecinto = recintos[0]?.id_recinto;
  if (!idRecinto) {
    const r = await query(
      `INSERT INTO recinto (nombre, comuna) VALUES ('Club Deportivo Chillán Oriente', 'Chillán') RETURNING id_recinto`
    );
    idRecinto = r.rows[0].id_recinto;
    const c = await query(
      `INSERT INTO cancha (id_recinto, nombre, superficie, dimensiones, potencia_luz_kw)
       VALUES ($1, 'Cancha baby fútbol', 'Pasto sintético', '30 m x 45 m', 0.50) RETURNING id_cancha`,
      [idRecinto]
    );
    await query(
      `INSERT INTO regla_precio (id_cancha, precio_valle, precio_punta, hora_inicio_punta, tolerancia_ingreso_min)
       VALUES ($1, 22000, 28000, '17:00', 15)`,
      [c.rows[0].id_cancha]
    );
    console.log('[SEED] Recinto, cancha y tarifa inicial creados.');
  }

  const { rows: users } = await query('SELECT COUNT(*)::int AS n FROM usuario');
  if (users[0].n === 0) {
    const s = config.seed;
    const totpSecret = s.ownerTotpSecret || generateTotpSecret();
    await query(
      `INSERT INTO usuario (nombre, correo, password_hash, rol, totp_secreto, consentimiento_legal) VALUES
       ('Dueño X', $1, $2, 'owner', $3, TRUE),
       ('Funcionario del recinto', $4, $5, 'staff', NULL, TRUE),
       ('Jugador de prueba', $6, $7, 'player', NULL, TRUE)`,
      [
        s.ownerEmail, hashPassword(s.ownerPassword), totpSecret,
        s.staffEmail, hashPassword(s.staffPassword),
        s.playerEmail, hashPassword(s.playerPassword),
      ]
    );
    console.log('[SEED] Usuarios iniciales creados (dueño, funcionario y jugador de prueba).');
    console.log('[SEED] Clave MFA del dueño (agrégala a Google Authenticator):');
    console.log(`       Secreto: ${totpSecret}`);
    console.log(`       URI:     ${totpUri(totpSecret, s.ownerEmail)}`);
  }
}
