import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CalendarCheck, CreditCard, QrCode, X } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { useLiveStream } from '../hooks/useLiveStream';
import { ESTADO_RESERVA, canchaApi, formatClp, formatFecha, reservasApi, todayIso } from '../services/api';
import ui from './ui.module.css';

const DIAS = Array.from({ length: 8 }, (_, i) => todayIso(i));

const slotClass = (b, selected) =>
  [
    ui.slot,
    b.estado === 'libre' ? ui.slotFree : '',
    b.estado === 'ocupado' ? ui.slotBusy : '',
    b.estado === 'pasado' ? ui.slotPast : '',
    b.estado === 'bloqueado' ? ui.slotHeld : '',
    b.tipo === 'punta' ? ui.slotPunta : '',
    selected ? ui.slotSelected : '',
  ].join(' ');

const slotLabel = (b) =>
  b.estado === 'libre'
    ? `${formatClp(b.precio)} · ${b.tipo}`
    : { ocupado: 'Ocupado', pasado: 'Ya pasó', bloqueado: 'En proceso de pago' }[b.estado];

export function ReservarPage() {
  const navigate = useNavigate();
  const [fecha, setFecha] = useState(DIAS[0]);
  const [disp, setDisp] = useState(null);
  const [seleccion, setSeleccion] = useState(null);
  const [pendiente, setPendiente] = useState(null); // reserva en pendiente_pago
  const [mias, setMias] = useState([]);
  const [error, setError] = useState('');
  const [aviso, setAviso] = useState('');
  const [busy, setBusy] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [d, m] = await Promise.all([canchaApi.disponibilidad(fecha), reservasApi.mias()]);
      setDisp(d);
      setMias(m);
    } catch (e) {
      setError(e.message);
    }
  }, [fecha]);

  useEffect(() => {
    setSeleccion(null);
    cargar();
  }, [cargar]);

  // Si otra persona reserva o libera un horario, la grilla se actualiza sola.
  useLiveStream({ reserva: () => cargar(), poll: () => cargar() });

  const reservar = async () => {
    setError('');
    setAviso('');
    setBusy(true);
    try {
      const r = await reservasApi.crear(fecha, seleccion.horaInicio);
      setPendiente(r);
    } catch (e) {
      setError(e.message);
      cargar();
    } finally {
      setBusy(false);
    }
  };

  const pagar = async (resultado) => {
    setBusy(true);
    setError('');
    try {
      const r = await reservasApi.pagar(pendiente.codigo, resultado);
      setAviso(`Reserva ${r.codigo} confirmada para el ${formatFecha(r.fecha)} a las ${r.horaInicio}.`);
    } catch (e) {
      setError(e.message);
    } finally {
      setPendiente(null);
      setSeleccion(null);
      setBusy(false);
      cargar();
    }
  };

  const cancelar = async (codigo) => {
    if (!window.confirm('¿Cancelar esta reserva? El horario quedará disponible para otros jugadores.')) return;
    try {
      await reservasApi.cancelar(codigo);
      cargar();
    } catch (e) {
      setError(e.message);
    }
  };

  const proximas = mias.filter((r) => ['confirmada', 'en_curso', 'pendiente_pago'].includes(r.estado));
  const historial = mias.filter((r) => !['confirmada', 'en_curso', 'pendiente_pago'].includes(r.estado)).slice(0, 8);

  return (
    <AppShell
      title="Reservar cancha"
      subtitle={disp ? `${disp.cancha.recinto} · ${disp.cancha.nombre} (${disp.cancha.superficie}, ${disp.cancha.dimensiones})` : 'Cargando cancha…'}
    >
      {error && <div className={ui.alertError}>{error}</div>}
      {aviso && (
        <div className={ui.alertOk}>
          {aviso}{' '}
          <button type="button" className={ui.btnGhost} onClick={() => navigate('/mi-acceso-qr')}>
            <QrCode size={14} /> Ver mi ticket QR
          </button>
        </div>
      )}

      <div className={ui.grid2}>
        <section className={ui.card}>
          <h2 className={ui.cardTitle}>Elige día y horario</h2>
          <p className={ui.cardSub}>
            {disp &&
              `Tarifa valle ${formatClp(disp.cancha.tarifa.precioValle)} · punta ${formatClp(disp.cancha.tarifa.precioPunta)} desde las ${disp.cancha.tarifa.horaInicioPunta}. Bloques de ${disp.cancha.duracionBloqueMin} minutos.`}
          </p>
          <div className={ui.days}>
            {DIAS.map((d) => (
              <button key={d} type="button" className={`${ui.day} ${d === fecha ? ui.dayActive : ''}`} onClick={() => setFecha(d)}>
                {d === DIAS[0] ? 'Hoy' : formatFecha(d)}
              </button>
            ))}
          </div>
          <div className={ui.slots}>
            {disp?.bloques.map((b) => (
              <button
                key={b.horaInicio}
                type="button"
                disabled={b.estado !== 'libre'}
                className={slotClass(b, seleccion?.horaInicio === b.horaInicio)}
                onClick={() => setSeleccion(b)}
              >
                {b.horaInicio}–{b.horaFin}
                <small>{slotLabel(b)}</small>
              </button>
            ))}
          </div>
        </section>

        <div className={ui.stack}>
          <section className={ui.card}>
            <h2 className={ui.cardTitle}>Resumen</h2>
            {!seleccion && !pendiente && <p className={ui.cardSub}>Selecciona un horario libre para continuar.</p>}

            {seleccion && !pendiente && (
              <>
                <p className={ui.cardSub}>
                  {formatFecha(fecha)} · {seleccion.horaInicio}–{seleccion.horaFin} · tarifa {seleccion.tipo}
                </p>
                <p className={ui.big}>{formatClp(seleccion.precio)}</p>
                <button type="button" className={ui.btnPrimary} disabled={busy} onClick={reservar}>
                  <CalendarCheck size={15} /> Reservar este horario
                </button>
              </>
            )}

            {pendiente && (
              <>
                <div className={ui.alertWarn}>
                  Horario bloqueado para ti mientras pagas (reserva {pendiente.codigo}). Si no pagas en 10 minutos se libera.
                </div>
                <p className={ui.big}>{formatClp(pendiente.precio)}</p>
                <p className={ui.cardSub}>
                  Pasarela de pago <b>simulada</b> para el prototipo (la integración con Webpay/Transbank queda para la implementación en el recinto).
                </p>
                <div className={ui.row}>
                  <button type="button" className={ui.btnPrimary} disabled={busy} onClick={() => pagar('aprobado')}>
                    <CreditCard size={15} /> Pagar (aprobado)
                  </button>
                  <button type="button" className={ui.btnDanger} disabled={busy} onClick={() => pagar('rechazado')}>
                    Simular pago rechazado
                  </button>
                </div>
              </>
            )}
          </section>

          <section className={ui.card}>
            <h2 className={ui.cardTitle}>Mis reservas</h2>
            {proximas.length === 0 && <p className={ui.cardSub}>No tienes reservas vigentes.</p>}
            <div className={ui.list}>
              {proximas.map((r) => (
                <div key={r.codigo} className={`${ui.item} ${ui.between}`}>
                  <div>
                    <b className={ui.mono}>{r.codigo}</b>
                    <div className={ui.cardSub} style={{ margin: 0 }}>
                      {formatFecha(r.fecha)} · {r.horaInicio}–{r.horaFin} · {formatClp(r.precio)}
                    </div>
                  </div>
                  <div className={ui.row}>
                    <span className={`${ui.badge} ${ui[ESTADO_RESERVA[r.estado].tone]}`}>{ESTADO_RESERVA[r.estado].label}</span>
                    {['confirmada', 'en_curso'].includes(r.estado) && (
                      <button type="button" className={ui.btnGhost} onClick={() => navigate('/mi-acceso-qr')} title="Ver QR">
                        <QrCode size={14} />
                      </button>
                    )}
                    {r.estado === 'confirmada' && (
                      <button type="button" className={ui.btnGhost} onClick={() => cancelar(r.codigo)} title="Cancelar">
                        <X size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            {historial.length > 0 && (
              <>
                <p className={ui.cardSub} style={{ marginTop: 14 }}>Historial</p>
                <div className={ui.list}>
                  {historial.map((r) => (
                    <div key={r.codigo} className={`${ui.item} ${ui.between}`}>
                      <span className={ui.mono}>
                        {r.codigo} · {formatFecha(r.fecha)} {r.horaInicio}
                      </span>
                      <span className={`${ui.badge} ${ui[ESTADO_RESERVA[r.estado].tone]}`}>{ESTADO_RESERVA[r.estado].label}</span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>
        </div>
      </div>
    </AppShell>
  );
}
