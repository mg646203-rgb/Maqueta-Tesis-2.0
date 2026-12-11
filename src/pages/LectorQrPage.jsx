import { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { Camera, CameraOff, CheckCircle2, CloudDownload, ImageUp, RefreshCw, ScanLine, WifiOff, XCircle } from 'lucide-react';
import { AppShell } from '../components/layout/AppShell';
import { accesoApi, formatHora } from '../services/api';
import { descargarLista, getEstadoOffline, sincronizar, validarOffline } from '../services/offline';
import ui from './ui.module.css';

// Lector de QR del acceso: usa la cámara del celular, tablet o notebook
// ubicado en la entrada. Cada lectura se valida en la API, que decide si se
// abre la puerta (orden MQTT al dispositivo).
// Las fotos de una pantalla tomadas con el celular son grandes, el QR suele quedar
// pequeño y aparecen rayas (moiré). Se prueban varios recortes centrados y tamaños
// hasta encontrar el código. Si el navegador trae BarcodeDetector, se usa primero.
async function decodificarFoto(bitmap, canvas) {
  if ('BarcodeDetector' in window) {
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const found = await detector.detect(bitmap);
      if (found[0]?.rawValue) return found[0].rawValue;
    } catch {
      // sin soporte: se continúa con jsQR
    }
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const recortes = [1, 0.7, 0.5, 0.35];
  const tamanos = [900, 1400, 600, 2000];
  for (const recorte of recortes) {
    const w = bitmap.width * recorte;
    const h = bitmap.height * recorte;
    const sx = (bitmap.width - w) / 2;
    const sy = (bitmap.height - h) / 2;
    for (const tam of tamanos) {
      const escala = Math.min(1, tam / Math.max(w, h));
      canvas.width = Math.max(1, Math.round(w * escala));
      canvas.height = Math.max(1, Math.round(h * escala));
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, sx, sy, w, h, 0, 0, canvas.width, canvas.height);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
      if (code?.data) return code.data;
    }
  }
  return null;
}

export function LectorQrPage() {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const lastRef = useRef({ token: '', at: 0 });
  const busyRef = useRef(false);
  const [camaraOn, setCamaraOn] = useState(false);
  const [manual, setManual] = useState('');
  const [resultado, setResultado] = useState(null);
  const [historial, setHistorial] = useState([]);
  const [error, setError] = useState('');
  const [simularCorte, setSimularCorte] = useState(false);
  const simularRef = useRef(false);
  const [offline, setOffline] = useState(getEstadoOffline());
  const [avisoOffline, setAvisoOffline] = useState('');
  const refrescarOffline = useCallback(() => setOffline(getEstadoOffline()), []);
  // Sin https (p. ej. celular en la red local) el navegador no permite video en vivo:
  // en ese caso se usa solo la foto del QR.
  const videoDisponible = typeof window !== 'undefined' && window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

  const mostrar = (res, total) => {
    const entry = { ...res, totalMs: total, hora: new Date().toISOString() };
    setResultado(entry);
    setHistorial((h) => [entry, ...h].slice(0, 12));
  };

  const validar = useCallback(async (token) => {
    if (busyRef.current) return;
    busyRef.current = true;
    const t0 = performance.now();
    try {
      // Sin internet (o corte simulado para la demostración) se valida con la lista local.
      if (simularRef.current || navigator.onLine === false) {
        mostrar(await validarOffline(token), Math.round(performance.now() - t0));
        refrescarOffline();
        setError('');
        return;
      }
      try {
        const res = await accesoApi.validar(token.trim());
        mostrar(res, Math.round(performance.now() - t0));
        setError('');
      } catch (e) {
        if (e.code === 'NETWORK' || e.status >= 502) {
          mostrar(await validarOffline(token), Math.round(performance.now() - t0));
          refrescarOffline();
          setError('');
        } else {
          setError(e.message);
        }
      }
    } finally {
      busyRef.current = false;
    }
  }, [refrescarOffline]);

  const actualizarLista = useCallback(async (silencioso = false) => {
    if (simularRef.current) return;
    try {
      const lista = await descargarLista();
      if (!silencioso) setAvisoOffline(`Lista actualizada: ${lista.entradas.length} reservas pagadas de hoy y mañana.`);
    } catch (e) {
      if (!silencioso) setAvisoOffline(`No se pudo descargar la lista: ${e.message}`);
    }
    refrescarOffline();
  }, [refrescarOffline]);

  const enviarPendientes = useCallback(async (silencioso = false) => {
    if (simularRef.current || !getEstadoOffline().pendientes) return;
    try {
      const r = await sincronizar();
      setAvisoOffline(`Sincronizado: ${r.registrados} lecturas registradas en el servidor${r.duplicados ? `, ${r.duplicados} ya estaban` : ''}${r.reservasCorregidas ? `, ${r.reservasCorregidas} reservas actualizadas` : ''}.`);
      await actualizarLista(true);
    } catch (e) {
      if (!silencioso) setAvisoOffline(`No se pudo sincronizar: ${e.message}`);
    }
    refrescarOffline();
  }, [actualizarLista, refrescarOffline]);

  // Con conexión: descarga la lista al abrir y cada 5 minutos, y envía lo pendiente cada 15 s.
  useEffect(() => {
    actualizarLista(true);
    enviarPendientes(true);
    const lista = setInterval(() => actualizarLista(true), 5 * 60 * 1000);
    const cola = setInterval(() => enviarPendientes(true), 15000);
    const alVolver = () => enviarPendientes(true);
    window.addEventListener('online', alVolver);
    return () => {
      clearInterval(lista);
      clearInterval(cola);
      window.removeEventListener('online', alVolver);
    };
  }, [actualizarLista, enviarPendientes]);

  const cambiarSimulacion = (valor) => {
    simularRef.current = valor;
    setSimularCorte(valor);
    if (!valor) setTimeout(() => enviarPendientes(false), 0);
  };

  const detener = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setCamaraOn(false);
  }, []);

  const iniciar = async () => {
    setError('');
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError('Este navegador no permite usar la cámara en esta dirección. Abre el lector en http://localhost:5173 desde el mismo notebook (o con https).');
      return;
    }
    let stream;
    try {
      // Primero intenta la cámara trasera (celular/tablet); si no existe, cualquier cámara.
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
    } catch (first) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: true });
      } catch (err) {
        const motivos = {
          NotAllowedError: 'El permiso de cámara fue bloqueado. Toca el ícono de la cámara o del candado en la barra de direcciones, elige "Permitir" y recarga la página. En Windows revisa también Configuración → Privacidad y seguridad → Cámara.',
          NotFoundError: 'No se encontró ninguna cámara conectada a este equipo.',
          NotReadableError: 'La cámara está siendo usada por otra aplicación (Discord, WhatsApp, Teams, Zoom…). Ciérrala y vuelve a intentar.',
          OverconstrainedError: 'La cámara no admite la configuración solicitada.',
          SecurityError: 'El navegador bloqueó la cámara por seguridad. Usa http://localhost:5173 o https.',
        };
        setError(`${motivos[err.name] || 'No se pudo abrir la cámara.'} (${err.name || first.name})`);
        return;
      }
    }
    streamRef.current = stream;
    videoRef.current.srcObject = stream;
    await videoRef.current.play().catch(() => {});
    setCamaraOn(true);
  };

  // Lectura desde una foto: en el celular abre la cámara del teléfono y funciona
  // aunque la página no sea https (no usa video en vivo).
  const leerDesdeFoto = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    try {
      const bitmap = await createImageBitmap(file);
      const data = await decodificarFoto(bitmap, canvasRef.current);
      if (!data) {
        setError('No se encontró un QR en la foto. Acércate para que el QR ocupe buena parte de la foto, sácala de frente, sin reflejos y enfocada.');
        return;
      }
      validar(data);
    } catch {
      setError('No se pudo leer la imagen.');
    }
  };

  // Bucle de lectura: ~6 cuadros por segundo.
  useEffect(() => {
    if (!camaraOn) return undefined;
    const timer = setInterval(() => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || video.readyState < 2) return;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(video, 0, 0);
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const code = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' });
      if (code?.data) {
        const now = Date.now();
        // Evita validar el mismo QR varias veces seguidas mientras sigue frente a la cámara.
        if (code.data !== lastRef.current.token || now - lastRef.current.at > 5000) {
          lastRef.current = { token: code.data, at: now };
          validar(code.data);
        }
      }
    }, 160);
    return () => clearInterval(timer);
  }, [camaraOn, validar]);

  useEffect(() => detener, [detener]);

  return (
    <AppShell title="Lector QR del acceso" subtitle="Escanea el ticket del jugador. Si es válido, la API ordena abrir la puerta y encender las luces.">
      {error && <div className={ui.alertError}>{error}</div>}
      <div className={ui.grid2}>
        <section className={ui.card}>
          <div className={ui.between} style={{ marginBottom: 12 }}>
            <h2 className={ui.cardTitle}>Cámara</h2>
            {videoDisponible && (camaraOn ? (
              <button type="button" className={ui.btn} onClick={detener}>
                <CameraOff size={15} /> Detener
              </button>
            ) : (
              <button type="button" className={ui.btnPrimary} onClick={iniciar}>
                <Camera size={15} /> Activar cámara
              </button>
            ))}
          </div>
          <video ref={videoRef} className={ui.video} muted playsInline style={{ display: camaraOn ? 'block' : 'none' }} />
          {!camaraOn && (
            <div className={ui.empty}>
              {videoDisponible
                ? 'Activa la cámara y acerca el QR del jugador, o toma una foto del QR.'
                : 'Toca el botón de abajo y sácale una foto al QR del jugador.'}
            </div>
          )}
          <label className={videoDisponible ? ui.btn : ui.btnPrimary} style={{ marginTop: 12, width: '100%' }}>
            <ImageUp size={15} /> Tomar foto del QR (o subir imagen)
            <input type="file" accept="image/*" capture="environment" onChange={leerDesdeFoto} style={{ display: 'none' }} />
          </label>
          <canvas ref={canvasRef} style={{ display: 'none' }} />

          <form
            style={{ marginTop: 14 }}
            onSubmit={(e) => {
              e.preventDefault();
              if (manual.trim()) validar(manual);
            }}
          >
            <label className={ui.label} htmlFor="manual-token">Ingreso manual del código (respaldo)</label>
            <div className={ui.row}>
              <input
                id="manual-token"
                className={ui.input}
                style={{ flex: 1 }}
                placeholder="CS1.CS-261210-XXXXXX.…"
                value={manual}
                onChange={(e) => setManual(e.target.value)}
              />
              <button type="submit" className={ui.btn}>
                <ScanLine size={15} /> Validar
              </button>
            </div>
          </form>
        </section>

        <div className={ui.stack}>
          <section className={`${ui.scanResult} ${resultado ? (resultado.autorizado ? ui.scanOk : ui.scanFail) : ''}`}>
            {!resultado && <p className={ui.cardSub}>Esperando lectura…</p>}
            {resultado && (
              <>
                {resultado.autorizado ? <CheckCircle2 size={44} color="var(--accent)" /> : <XCircle size={44} color="var(--danger)" />}
                {resultado.offline && <p className={ui.mono}>MODO SIN CONEXIÓN</p>}
                <p className={ui.big}>{resultado.autorizado ? 'ACCESO AUTORIZADO' : 'ACCESO DENEGADO'}</p>
                <p className={ui.cardSub}>{resultado.mensaje}</p>
                {resultado.codigo && (
                  <p className={ui.mono}>
                    {resultado.codigo} · {resultado.horaInicio}–{resultado.horaFin}
                  </p>
                )}
                {resultado.autorizado && resultado.offline && (
                  <p className={ui.cardSub}>
                    Sin conexión con el servidor no se pueden enviar órdenes MQTT: abra la puerta con el pulsador manual del acceso y
                    encienda las luces desde el tablero. La lectura quedó guardada y se enviará al servidor al volver internet.
                  </p>
                )}
                {resultado.autorizado && !resultado.offline && (
                  <p className={ui.cardSub}>
                    Puerta: {resultado.puerta.ok ? `confirmada por ${resultado.puerta.dispositivo} en ${resultado.puerta.latenciaMs} ms` : `⚠ ${resultado.puerta.error}`}
                    <br />
                    Luces: {resultado.luces.ok ? `confirmadas por ${resultado.luces.dispositivo} en ${resultado.luces.latenciaMs} ms` : `⚠ ${resultado.luces.error}`}
                  </p>
                )}
                <p className={ui.cardSub}>Tiempo total de respuesta: {resultado.totalMs} ms</p>
              </>
            )}
          </section>

          <section className={ui.card}>
            <div className={ui.between} style={{ marginBottom: 8 }}>
              <h2 className={ui.cardTitle}><WifiOff size={16} /> Modo sin conexión</h2>
              {simularCorte && <span className={ui.mono}>CORTE SIMULADO</span>}
            </div>
            {avisoOffline && <p className={ui.cardSub}>{avisoOffline}</p>}
            <p className={ui.cardSub}>
              {offline.hayLista
                ? `Lista local: ${offline.entradas} reservas pagadas (descargada ${formatHora(offline.generadaEn)})${offline.vencida ? ' · VENCIDA, actualícela' : ''}.`
                : 'Aún no hay lista descargada. Se descarga sola mientras haya internet.'}
              <br />
              Lecturas pendientes de enviar al servidor: {offline.pendientes}
            </p>
            <div className={ui.row} style={{ flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className={ui.btn} onClick={() => actualizarLista(false)} disabled={simularCorte}>
                <CloudDownload size={15} /> Actualizar lista
              </button>
              <button type="button" className={ui.btn} onClick={() => enviarPendientes(false)} disabled={simularCorte || !offline.pendientes}>
                <RefreshCw size={15} /> Sincronizar ahora
              </button>
              <label className={ui.btn}>
                <input type="checkbox" checked={simularCorte} onChange={(e) => cambiarSimulacion(e.target.checked)} /> Simular corte de internet
              </label>
            </div>
          </section>

          <section className={ui.card}>
            <h2 className={ui.cardTitle}>Últimas lecturas</h2>
            {historial.length === 0 && <p className={ui.cardSub}>Sin lecturas en esta sesión.</p>}
            <div className={ui.log}>
              {historial.map((h, i) => (
                <div key={i}>
                  {formatHora(h.hora)} · {h.autorizado ? '✔' : '✖'} {h.codigo || '—'} · {h.motivo}{h.offline ? ' · offline' : ''} · {h.totalMs} ms
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
