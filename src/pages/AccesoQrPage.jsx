import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import { CalendarPlus, Copy } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { useLiveStream } from '../hooks/useLiveStream';
import { ESTADO_RESERVA, canchaApi, formatClp, formatFecha, reservasApi } from '../services/api';
import ui from './ui.module.css';

function restarMinutos(hora, min) {
  const [h, m] = hora.split(':').map(Number);
  const t = h * 60 + m - min;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}

export function AccesoQrPage() {
  const navigate = useNavigate();
  const [vigentes, setVigentes] = useState(null);
  const [codigo, setCodigo] = useState(null);
  const [ticket, setTicket] = useState(null);
  const [tolerancia, setTolerancia] = useState(15);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    try {
      const [mias, cancha] = await Promise.all([reservasApi.mias(), canchaApi.get()]);
      setTolerancia(cancha.tarifa.toleranciaIngresoMin);
      const v = mias
        .filter((r) => ['confirmada', 'en_curso'].includes(r.estado))
        .sort((a, b) => `${a.fecha}${a.horaInicio}`.localeCompare(`${b.fecha}${b.horaInicio}`));
      setVigentes(v);
      setCodigo((prev) => (v.some((r) => r.codigo === prev) ? prev : v[0]?.codigo || null));
    } catch (e) {
      setError(e.message);
    }
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  useEffect(() => {
    if (!codigo) {
      setTicket(null);
      return;
    }
    reservasApi.qr(codigo).then(setTicket).catch((e) => setError(e.message));
  }, [codigo]);

  // Cuando el QR se valida en el acceso, el estado cambia a "En curso" sin recargar.
  useLiveStream({
    poll: () => {
      cargar();
      if (codigo) reservasApi.qr(codigo).then(setTicket).catch(() => setTicket(null));
    },
    reserva: (ev) => {
      if (ev.codigo && ev.codigo === codigo) {
        cargar();
        reservasApi.qr(codigo).then(setTicket).catch(() => setTicket(null));
      }
    },
  });

  const r = ticket?.reserva;

  return (
    <AppShell title="Mi ticket QR" subtitle="Muestra este código en el lector del acceso. Solo es válido en el horario de tu reserva.">
      {error && <div className={ui.alertError}>{error}</div>}

      {vigentes && vigentes.length === 0 && (
        <div className={ui.card}>
          <div className={ui.empty}>
            No tienes reservas pagadas vigentes.
            <div style={{ marginTop: 12 }}>
              <button type="button" className={ui.btnPrimary} onClick={() => navigate('/reservar')}>
                <CalendarPlus size={15} /> Reservar cancha
              </button>
            </div>
          </div>
        </div>
      )}

      {vigentes && vigentes.length > 0 && (
        <div className={ui.grid2}>
          <section className={`${ui.card} ${ui.center}`}>
            {r ? (
              <>
                <span className={`${ui.badge} ${ui[ESTADO_RESERVA[r.estado].tone]}`}>{ESTADO_RESERVA[r.estado].label}</span>
                <p className={ui.big}>{r.codigo}</p>
                <div className={ui.qrBox}>
                  <QRCodeSVG value={ticket.token} size={230} level="M" />
                </div>
                <p className={ui.cardSub} style={{ marginTop: 12 }}>
                  {formatFecha(r.fecha)} · {r.horaInicio}–{r.horaFin} · {formatClp(r.precio)}
                </p>
                <p className={ui.cardSub}>
                  Puedes ingresar desde las <b>{restarMinutos(r.horaInicio, tolerancia)}</b> ({tolerancia} min antes) hasta las{' '}
                  <b>{r.horaFin}</b>. Dentro de tu horario el QR permite reingresar.
                </p>
                <button
                  type="button"
                  className={ui.btnGhost}
                  onClick={() => navigator.clipboard?.writeText(ticket.token)}
                  title="Copiar el código para ingresarlo a mano en el lector"
                >
                  <Copy size={14} /> Copiar código del ticket
                </button>
              </>
            ) : (
              <p className={ui.cardSub}>Cargando ticket…</p>
            )}
          </section>

          <section className={ui.card}>
            <h2 className={ui.cardTitle}>Reservas vigentes</h2>
            <p className={ui.cardSub}>Selecciona la reserva para ver su QR.</p>
            <div className={ui.list}>
              {vigentes.map((v) => (
                <button
                  key={v.codigo}
                  type="button"
                  className={`${ui.slot} ${v.codigo === codigo ? ui.slotSelected : ui.slotFree}`}
                  onClick={() => setCodigo(v.codigo)}
                >
                  {v.codigo}
                  <small>
                    {formatFecha(v.fecha)} · {v.horaInicio}–{v.horaFin} · {ESTADO_RESERVA[v.estado].label}
                  </small>
                </button>
              ))}
            </div>
            <p className={ui.cardSub} style={{ marginTop: 14 }}>
              El código está firmado digitalmente por el servidor: no se puede falsificar ni modificar, y fuera de tu horario es rechazado.
            </p>
          </section>
        </div>
      )}
    </AppShell>
  );
}
