import { Navigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import styles from './AuthGuards.module.css';

export function PublicOnlyRoute() {
  const { isAuthenticated, isInitializing, homeRoute } = useAuth();

  if (isInitializing) {
    return (
      <div className={styles.loadingScreen} role="status" aria-live="polite">
        <div className={styles.spinner} />
        <span>Cargando plataforma...</span>
      </div>
    );
  }

  if (isAuthenticated) {
    return <Navigate to={homeRoute} replace />;
  }

  return <Outlet />;
}
