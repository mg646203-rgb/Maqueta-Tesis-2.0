import { QRCodeSVG } from 'qrcode.react';
import ui from './ui.module.css';

// Página pública para la demostración: muestra un QR con la dirección actual de la
// plataforma, para que los celulares la abran escaneándolo (sin escribir el link).
export function CelularPage() {
  const base = `${window.location.origin}${window.location.pathname.replace(/gemelo\.html$/, '')}`;
  const url = `${base}#/login`;
  return (
    <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <div className={`${ui.card} ${ui.center}`} style={{ maxWidth: 460 }}>
        <h1 className={ui.cardTitle} style={{ fontSize: 22 }}>CanCha Smart</h1>
        <p className={ui.cardSub}>Escanea este código con la cámara del celular para abrir la plataforma.</p>
        <div className={ui.qrBox}>
          <QRCodeSVG value={url} size={280} level="M" />
        </div>
        <p className={ui.mono} style={{ wordBreak: 'break-all', marginTop: 14, fontSize: 13 }}>{url}</p>
        <p className={ui.cardSub}>
          Gemelo 3D: <a href={`${base}gemelo.html`} style={{ color: 'var(--accent)' }}>{`${base}gemelo.html`}</a>
        </p>
      </div>
    </div>
  );
}
