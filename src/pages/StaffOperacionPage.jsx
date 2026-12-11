import { useCallback, useEffect, useState } from 'react';
import { DoorClosed, DoorOpen, Lightbulb, LightbulbOff, RefreshCw } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { useLiveStream } from '../hooks/useLiveStream';
import { ESTADO_RESERVA, formatClp, formatHora, iotApi, reservasApi, todayIso } from '../services/api';
import ui from './ui.module.css';

const MOTIVO_TXT = {
  ingreso: 'Ingreso',
  reingreso: 'Reingreso',
  qr_invalido: 'QR inválido',
  no_existe: 'Reserva inexistente',
  no_pagada: 'No pagada',
  cancelada: 'Cancelada',
  anticipado: 'Antes de horario',
  vencido: 'Fuera de horario',
  otra_fecha: 'Otro día',
  no_en_lista: 'No figura en lista offline',
  offline_inconsistente: 'Offline inconsistente',
};

// Operación diaria del recinto: estado de los dispositivos, control manual de
// respaldo, reservas del día y registro de eventos en vivo.
export function StaffOperacionPage() {
  const [mqtt, setMqtt] = useState(null);
  const [dispositivos, setDispositivos] = useState({});
  const [reservas, setReservas] = useState([]);
  const [log, setLog] = useState([]);
  const [error, setError] = useState('');
  const [enviando, setEnviando] = useState('');

  const addLog = (text) => setLog((l) => [{ t: new Date().toISOString(), text }, ...l].slice(0, 80));

  const cargar = useCallback(async () => {
    try {
      const [d, r, ev] = await Promise.all([iotApi.dispositivos(), reservasApi.porFecha(todayIso()), iotApi.eventos(25)]);
      setMqtt(d.mqtt);
      setDispositivos(Object.fromEntries(d.dispositivos.map((x) => [x.codigo, x])));
      setReservas(r);
      // Historial inicial desde la base de datos
      const hist = [
        ...ev.accesos.map((a) => ({ t: a.fecha_hora, text: `ACCESO ${a.resultado === 'autorizado' ? '✔' : '✖'} ${a.codigo || '—'} · ${MOTIVO_TXT[a.motivo] || a.motivo}${a.origen === 'offline' ? ' · SIN CONEXIÓN' : ''} · ${a.latencia_validacion_ms ?? '?'} ms` })),
        ...ev.comandos.map((c) => ({ t: c.enviado_en, text: `MQTT ${c.topico} ${c.accion} (${c.origen}) · ${c.ack_dispositivo ? `ack ${c.ack_dispositivo} ${c.latencia_ms} ms` : 'sin ack'}` })),
      ].sort((a, b) => new Date(b.t) - new Date(a.t));
      setLog(hist.slice(0, 80));
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useLiveStream({
    poll: () => cargar(),
    dispositivo: (d) => setDispositivos((prev) => ({ ...prev, [d.codigo]: d })),
    acceso: (a) => {
      if (a.sincronizacion) {
        addLog(`SINCRONIZACIÓN: ${a.registrados} lecturas hechas sin conexión llegaron al servidor`);
        cargar();
        return;
      }
      addLog(`ACCESO ${a.autorizado ? '✔' : '✖'} ${a.codigo || '—'} · ${MOTIVO_TXT[a.motivo] || a.motivo} · ${a.latenciaValidacionMs} ms`);
      reservasApi.porFecha(todayIso()).then(setReservas).catch(() => {});
    },
    comando: (c) => addLog(`ACK ${c.accion} confirmado por ${c.dispositivo} en ${c.latenciaMs} ms`),
    reserva: () => reservasApi.porFecha(todayIso()).then(setReservas).catch(() => {}),
  });

  const comando = async (accion) => {
    setEnviando(accion);
    setError('');
    try {
      const r = await iotApi.comando(accion);
      if (!r.ok) setError(`La orden se publicó pero ningún dispositivo la confirmó (${r.error}).`);
      addLog(`MANUAL ${accion} · ${r.ok ? `confirmado por ${r.dispositivo} en ${r.latenciaMs} ms` : 'sin confirmación'}`);
    } catch (e) {
      setError(e.message);
    } finally {
      setEnviando('');
    }
  };

  const lista = Object.values(dispositivos);

  return (
    <AppShell title="Operación del recinto" subtitle="Estado de los dispositivos, control manual de respaldo y reservas de hoy.">
      {error && <div className={ui.alertError}>{error}</div>}
      <div className={ui.grid2}>
        <div className={ui.stack}>
          <section className={ui.card}>
            <div className={ui.between}>
              <h2 className={ui.cardTitle}>Dispositivos</h2>
              <span className={`${ui.badge} ${mqtt?.connected ? ui.ok : ui.danger}`}>
                API ↔ broker MQTT: {mqtt?.connected ? 'conectado' : 'desconectado'}
              </span>
            </div>
            <p className={ui.cardSub}>Se actualiza en vivo con los mensajes que publica cada dispositivo.</p>
            {lista.length === 0 && <div className={ui.empty}>Ningún dispositivo se ha conectado todavía. Abre el gemelo 3D o enciende el ESP32.</div>}
            <div className={ui.list}>
              {lista.map((d) => (
                <div key={d.codigo} className={`${ui.item} ${ui.device}`}>
                  <div>
                    <b>
                      <span className={`${ui.dot} ${d.enLinea ? ui.dotOn : ''}`} />
                      {d.codigo}
                    </b>
                    <div className={ui.cardSub} style={{ margin: 0 }}>
                      {d.tipo === 'GEMELO_DIGITAL' ? 'Gemelo digital 3D' : 'Controlador ESP32'} · {d.enLinea ? 'en línea' : 'desconectado'}
                    </div>
                  </div>
                  <div className={ui.row}>
                    <span className={`${ui.badge} ${d.estado?.puerta === 'abierta' ? ui.warning : ui.muted}`}>Puerta {d.estado?.puerta || '?'}</span>
                    <span className={`${ui.badge} ${d.estado?.luces === 'on' ? ui.ok : ui.muted}`}>Luces {d.estado?.luces === 'on' ? 'encendidas' : 'apagadas'}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className={ui.card}>
            <h2 className={ui.cardTitle}>Control manual (respaldo)</h2>
            <p className={ui.cardSub}>Para casos excepcionales: cliente sin QR, falla del lector o mantención. Cada orden queda registrada con el usuario.</p>
            <div className={ui.row}>
              <button type="button" className={ui.btn} disabled={!!enviando} onClick={() => comando('abrir')}><DoorOpen size={15} /> Abrir puerta</button>
              <button type="button" className={ui.btn} disabled={!!enviando} onClick={() => comando('cerrar')}><DoorClosed size={15} /> Cerrar puerta</button>
              <button type="button" className={ui.btn} disabled={!!enviando} onClick={() => comando('luces_on')}><Lightbulb size={15} /> Encender luces</button>
              <button type="button" className={ui.btn} disabled={!!enviando} onClick={() => comando('luces_off')}><LightbulbOff size={15} /> Apagar luces</button>
            </div>
          </section>

          <section className={ui.card}>
            <div className={ui.between}>
              <h2 className={ui.cardTitle}>Reservas de hoy</h2>
              <button type="button" className={ui.btnGhost} onClick={cargar}><RefreshCw size={14} /></button>
            </div>
            {reservas.length === 0 ? (
              <p className={ui.cardSub}>No hay reservas para hoy.</p>
            ) : (
              <table className={ui.table}>
                <thead><tr><th>Hora</th><th>Código</th><th>Jugador</th><th>Monto</th><th>Estado</th></tr></thead>
                <tbody>
                  {reservas.map((r) => (
                    <tr key={r.codigo}>
                      <td className={ui.mono}>{r.horaInicio}–{r.horaFin}</td>
                      <td className={ui.mono}>{r.codigo}</td>
                      <td>{r.usuario?.nombre}</td>
                      <td>{formatClp(r.precio)}</td>
                      <td><span className={`${ui.badge} ${ui[ESTADO_RESERVA[r.estado].tone]}`}>{ESTADO_RESERVA[r.estado].label}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>

        <section className={ui.card}>
          <h2 className={ui.cardTitle}>Registro de eventos</h2>
          <p className={ui.cardSub}>Lecturas de QR y órdenes MQTT con su confirmación (guardadas en PostgreSQL).</p>
          <div className={ui.log} style={{ maxHeight: 640 }}>
            {log.map((l, i) => (
              <div key={i}>{formatHora(l.t)} · {l.text}</div>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
