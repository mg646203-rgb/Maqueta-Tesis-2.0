import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import styles from './AuthGuards.module.css';

export function ProtectedRoute({ allowedRoles }) {
  const { isAuthenticated, isInitializing, role, homeRoute } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className={styles.loadingScreen} role="status" aria-live="polite">
        <div className={styles.spinner} />
        <span>Verificando sesión segura JWT...</span>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (Array.isArray(allowedRoles) && allowedRoles.length > 0 && !allowedRoles.includes(role)) {
    return <Navigate to={homeRoute} replace />;
  }

  return <Outlet />;
}
