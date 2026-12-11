import { NavLink, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Box,
  CalendarClock,
  LogOut,
  QrCode,
  ScanLine,
  ShieldCheck,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { GEMELO_URL, ROLE_LABELS } from '../../services/api';
import styles from './AppShell.module.css';

const NAV = {
  player: [
    { to: '/reservar', label: 'Reservar', icon: CalendarClock },
    { to: '/mi-acceso-qr', label: 'Mi ticket QR', icon: QrCode },
  ],
  owner: [
    { to: '/panel-dueno', label: 'Panel del dueño', icon: BarChart3 },
    { to: '/operacion', label: 'Operación', icon: Wrench },
    { to: '/lector', label: 'Lector QR', icon: ScanLine },
  ],
  staff: [
    { to: '/operacion', label: 'Operación', icon: Wrench },
    { to: '/lector', label: 'Lector QR', icon: ScanLine },
  ],
};

export function AppShell({ title, subtitle, actions, children }) {
  const { user, role, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarInner}>
          <div className={styles.brand}>
            <div className={styles.brandMark} aria-hidden="true">
              <span>C</span>
              <span className={styles.brandCorner} />
            </div>
            <span className={styles.brandText}>CanCha Smart</span>
          </div>

          <nav className={styles.nav} aria-label="Navegación principal">
            {(NAV[role] || []).map(({ to, label, icon: Icon }) => (
              <NavLink
                key={to}
                to={to}
                className={({ isActive }) => `${styles.navLink} ${isActive ? styles.navActive : ''}`}
              >
                <Icon size={14} />
                <span>{label}</span>
              </NavLink>
            ))}
            {(role === 'owner' || role === 'staff') && (
              <a className={styles.navLink} href={GEMELO_URL} target="_blank" rel="noreferrer">
                <Box size={14} />
                <span>Gemelo 3D</span>
              </a>
            )}
          </nav>

          <div className={styles.userArea}>
            <div className={styles.userChip} title={`Rol: ${ROLE_LABELS[role] || role}`}>
              {role === 'owner' ? <ShieldCheck size={14} /> : <UserCheck size={14} />}
              <span>
                {user?.fullName || user?.email} · {ROLE_LABELS[role] || 'Usuario'}
              </span>
            </div>
            <button type="button" className={styles.logoutBtn} onClick={handleLogout}>
              <LogOut size={14} />
              <span>Salir</span>
            </button>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        {(title || actions) && (
          <div className={styles.pageHeader}>
            <div>
              {title && <h1 className={styles.pageTitle}>{title}</h1>}
              {subtitle && <p className={styles.pageSubtitle}>{subtitle}</p>}
            </div>
            {actions && <div className={styles.pageActions}>{actions}</div>}
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
