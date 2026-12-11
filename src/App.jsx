import { HashRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ProtectedRoute } from './components/auth/ProtectedRoute';
import { PublicOnlyRoute } from './components/auth/PublicOnlyRoute';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ReservarPage } from './pages/ReservarPage';
import { AccesoQrPage } from './pages/AccesoQrPage';
import { LectorQrPage } from './pages/LectorQrPage';
import { OwnerDashboardPage } from './pages/OwnerDashboardPage';
import { StaffOperacionPage } from './pages/StaffOperacionPage';
import { CelularPage } from './pages/CelularPage';

function RoleHomeRedirect() {
  const { homeRoute } = useAuth();
  return <Navigate to={homeRoute} replace />;
}

export function App() {
  return (
    <AuthProvider>
      <HashRouter>
        <Routes>
          <Route element={<PublicOnlyRoute />}>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/registro" element={<RegisterPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={['player']} />}>
            <Route path="/reservar" element={<ReservarPage />} />
            <Route path="/mi-acceso-qr" element={<AccesoQrPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={['owner']} />}>
            <Route path="/panel-dueno" element={<OwnerDashboardPage />} />
          </Route>

          <Route element={<ProtectedRoute allowedRoles={['staff', 'owner']} />}>
            <Route path="/operacion" element={<StaffOperacionPage />} />
            <Route path="/lector" element={<LectorQrPage />} />
          </Route>

          <Route path="/celular" element={<CelularPage />} />

          <Route path="/" element={<RoleHomeRedirect />} />
          <Route path="*" element={<RoleHomeRedirect />} />
        </Routes>
      </HashRouter>
    </AuthProvider>
  );
}

export default App;
