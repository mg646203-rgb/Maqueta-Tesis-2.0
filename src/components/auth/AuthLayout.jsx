import { ArrowUpRight } from 'lucide-react';
import styles from './AuthLayout.module.css';

const PASOS = [
  { titulo: '1 · Reserva en línea', detalle: 'Elige un horario libre y paga desde el celular.' },
  { titulo: '2 · Recibe tu ticket QR', detalle: 'El QR es válido solo para tu horario.' },
  { titulo: '3 · Muestra el QR en el acceso', detalle: 'La puerta se abre y las luces se encienden solas.' },
  { titulo: '4 · Fin del turno', detalle: 'Al terminar tu horario la iluminación se apaga.' },
];

export function AuthLayout({ children, sideTitle, sideSubtitle }) {

  return (
    <div className={styles.wrapper}>
      <aside className={styles.hudPanel} aria-label="Cómo funciona">
        <div className={styles.hudInner}>
          <div className={styles.brandRow}>
            <div className={styles.brandMark} aria-hidden="true">
              <span>C</span>
              <span className={styles.brandCorner} />
            </div>
            <span className={styles.brandName}>CanCha Smart-Complex</span>
          </div>

          <div className={styles.heroBlock}>
            <div className={styles.statusTag}>
              <span className={styles.liveDot} />
              <span>RECINTO PILOTO · CHILLÁN</span>
            </div>
            <h1 className={styles.heroTitle}>{sideTitle}</h1>
            <p className={styles.heroSubtitle}>{sideSubtitle}</p>
          </div>

          <div className={styles.boardCard}>
            <div className={styles.boardHeader}>
              <span>CÓMO FUNCIONA</span>
              <span>08:00 – 23:00</span>
            </div>

            <ul className={styles.boardList}>
              {PASOS.map((p) => (
                <li key={p.titulo} className={styles.boardRow}>
                  <div className={styles.boardVenue}>
                    <strong>{p.titulo}</strong>
                    <span>{p.detalle}</span>
                  </div>
                </li>
              ))}
            </ul>

            <div className={styles.boardFooter}>
              <span>Cancha de baby fútbol · pasto sintético</span>
              <span className={styles.footerBadge}>
                <span>Acceso QR en puerta</span>
                <ArrowUpRight size={13} />
              </span>
            </div>
          </div>
        </div>
      </aside>

      <main className={styles.formPanel}>
        <div className={styles.formContainer}>{children}</div>
      </main>
    </div>
  );
}
