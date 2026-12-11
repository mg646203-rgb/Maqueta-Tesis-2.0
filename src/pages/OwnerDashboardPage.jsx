import { useCallback, useEffect, useState } from 'react';
import { Save } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { useLiveStream } from '../hooks/useLiveStream';
import { ESTADO_RESERVA, canchaApi, formatClp, formatFecha, reservasApi, resumenApi, todayIso } from '../services/api';
import ui from './ui.module.css';

// Panel del dueño: indicadores del día calculados desde la base de datos real,
// configuración de tarifas y listado de reservas.
export function OwnerDashboardPage() {
  const [fecha, setFecha] = useState(todayIso());
  const [resumen, setResumen] = useState(null);
  const [reservas, setReservas] = useState([]);
  const [tarifa, setTarifa] = useState(null);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');

  const cargar = useCallback(async () => {
    try {
      const [s, r] = await Promise.all([resumenApi.get(fecha), reservasApi.porFecha(fecha)]);
      setResumen(s);
      setReservas(r);
    } catch (e) {
      setError(e.message);
    }
  }, [fecha]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    canchaApi.get().then((c) => setTarifa(c.tarifa)).catch((e) => setError(e.message));
  }, []);

  useLiveStream({ reserva: () => cargar(), acceso: () => cargar(), poll: () => cargar() });

  const guardarTarifa = async (e) => {
    e.preventDefault();
    setError('');
    setAviso('');
    try {
      const c = await canchaApi.actualizarTarifa({
        precioValle: Number(tarifa.precioValle),
        precioPunta: Number(tarifa.precioPunta),
        horaInicioPunta: tarifa.horaInicioPunta,
        toleranciaIngresoMin: Number(tarifa.toleranciaIngresoMin),
      });
      setTarifa(c.tarifa);
      setAviso('Tarifa actualizada. Aplica a las reservas nuevas; las ya pagadas mantienen su precio.');
    } catch (err) {
      setError(err.message);
    }
  };

  const set = (k) => (e) => setTarifa((t) => ({ ...t, [k]: e.target.value }));

  return (
    <AppShell
      title="Panel del dueño"
      subtitle="Indicadores del recinto calculados con las reservas y accesos registrados."
      actions={<input type="date" className={ui.input} value={fecha} onChange={(e) => setFecha(e.target.value)} />}
    >
      {error && <div className={ui.alertError}>{error}</div>}
      {aviso && <div className={ui.alertOk}>{aviso}</div>}

      {resumen && (
        <div className={ui.kpis} style={{ marginBottom: 18 }}>
          <div className={ui.kpi}><span>Reservas</span><b>{resumen.reservas}</b><small>de {resumen.totalBloques} bloques</small></div>
          <div className={ui.kpi}><span>Ocupación</span><b>{resumen.ocupacionPct}%</b><small>{resumen.reservasPunta} punta · {resumen.reservasValle} valle</small></div>
          <div className={ui.kpi}><span>Ingresos</span><b>{formatClp(resumen.ingresos)}</b><small>reservas pagadas</small></div>
          <div className={ui.kpi}><span>No asistieron</span><b>{resumen.noAsistio}</b><small>{resumen.canceladas} canceladas</small></div>
          <div className={ui.kpi}><span>Accesos autorizados</span><b>{resumen.accesos.autorizados}</b><small>{resumen.accesos.rechazados} rechazados</small></div>
          <div className={ui.kpi}><span>Validación QR</span><b>{resumen.accesos.validacion_prom_ms ?? '—'} ms</b><small>promedio del día</small></div>
          <div className={ui.kpi}><span>Órdenes IoT</span><b>{resumen.comandos.enviados}</b><small>{resumen.comandos.sinConfirmar} sin confirmar</small></div>
          <div className={ui.kpi}><span>Latencia MQTT</span><b>{resumen.comandos.latenciaPromMs ?? '—'} ms</b><small>máx. {resumen.comandos.latenciaMaxMs ?? '—'} ms</small></div>
        </div>
      )}

      <div className={ui.grid2}>
        <section className={ui.card}>
          <h2 className={ui.cardTitle}>Reservas del {formatFecha(fecha)}</h2>
          {reservas.length === 0 ? (
            <p className={ui.cardSub}>No hay reservas para esta fecha.</p>
          ) : (
            <table className={ui.table}>
              <thead><tr><th>Hora</th><th>Código</th><th>Jugador</th><th>Tarifa</th><th>Monto</th><th>Estado</th></tr></thead>
              <tbody>
                {reservas.map((r) => (
                  <tr key={r.codigo}>
                    <td className={ui.mono}>{r.horaInicio}</td>
                    <td className={ui.mono}>{r.codigo}</td>
                    <td>{r.usuario?.nombre}</td>
                    <td>{r.tipoTarifa}</td>
                    <td>{formatClp(r.precio)}</td>
                    <td><span className={`${ui.badge} ${ui[ESTADO_RESERVA[r.estado].tone]}`}>{ESTADO_RESERVA[r.estado].label}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>

        <section className={ui.card}>
          <h2 className={ui.cardTitle}>Tarifas y reglas de ingreso</h2>
          <p className={ui.cardSub}>El dueño define sus precios; el sistema los aplica automáticamente a cada horario.</p>
          {tarifa && (
            <form onSubmit={guardarTarifa}>
              <div className={ui.formGrid}>
                <div>
                  <label className={ui.label} htmlFor="t-valle">Precio valle (CLP)</label>
                  <input id="t-valle" className={ui.input} type="number" min="1000" step="500" value={tarifa.precioValle} onChange={set('precioValle')} />
                </div>
                <div>
                  <label className={ui.label} htmlFor="t-punta">Precio punta (CLP)</label>
                  <input id="t-punta" className={ui.input} type="number" min="1000" step="500" value={tarifa.precioPunta} onChange={set('precioPunta')} />
                </div>
                <div>
                  <label className={ui.label} htmlFor="t-hora">Punta desde</label>
                  <input id="t-hora" className={ui.input} type="time" step="3600" value={tarifa.horaInicioPunta} onChange={set('horaInicioPunta')} />
                </div>
                <div>
                  <label className={ui.label} htmlFor="t-tol">Ingreso anticipado (min)</label>
                  <input id="t-tol" className={ui.input} type="number" min="0" max="60" value={tarifa.toleranciaIngresoMin} onChange={set('toleranciaIngresoMin')} />
                </div>
              </div>
              <button type="submit" className={ui.btnPrimary}><Save size={15} /> Guardar</button>
            </form>
          )}
        </section>
      </div>
    </AppShell>
  );
}
