import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthLayout } from '../components/auth/AuthLayout';
import { LegalModal } from '../components/legal/LegalModal';
import { ROLE_HOME_ROUTES } from '../services/api';
import { sanitizeEmail, validateEmail } from '../utils/validators';
import styles from '../components/auth/AuthForm.module.css';

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [needsMfa, setNeedsMfa] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [legalModal, setLegalModal] = useState({ open: false, tab: 'terms' });

  const handleValidateField = (name, value) => {
    if (name === 'email') return validateEmail(value);
    if (name === 'password') return value ? '' : 'Ingresa tu contraseña.';
    return '';
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setServerError('');

    const cleanEmail = sanitizeEmail(email);
    const errors = {
      email: handleValidateField('email', cleanEmail),
      password: handleValidateField('password', password),
    };

    if (errors.email || errors.password) {
      setFieldErrors(errors);
      return;
    }

    setIsSubmitting(true);
    try {
      const session = await login({ email: cleanEmail, password, totpCode });
      const targetRoute = ROLE_HOME_ROUTES[session.user.role] || '/reservar';
      navigate(targetRoute, { replace: true });
    } catch (error) {
      if (error.code === 'MFA_REQUIRED' || error.code === 'INVALID_MFA') {
        setNeedsMfa(true);
      }
      setServerError(error.message || 'No fue posible iniciar sesión.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const fillDemoAccount = (preset) => {
    setFieldErrors({});
    setServerError('');
    if (preset === 'owner') {
      setEmail('dueno@canchasmart.cl');
      setPassword('Dueno2026!');
      setNeedsMfa(true);
      setTotpCode('');
    } else if (preset === 'staff') {
      setEmail('funcionario@canchasmart.cl');
      setPassword('Staff2026!');
      setNeedsMfa(false);
      setTotpCode('');
    } else {
      setEmail('jugador@canchasmart.cl');
      setPassword('Jugador2026!');
      setNeedsMfa(false);
      setTotpCode('');
    }
  };

  return (
    <AuthLayout
      sideTitle="Reserva, paga y entra a la cancha con tu QR."
      sideSubtitle="Plataforma de gestión del recinto piloto: reservas en línea, ticket QR, control de acceso e iluminación automáticos y panel para el dueño."
    >
      <div className={styles.card}>
        <header className={styles.header}>
          <h2 className={styles.title}>Iniciar sesión</h2>
          <p className={styles.subtitle}>
            Jugadores, funcionario y dueño (el dueño usa un código de su app autenticadora).
          </p>
        </header>

        {serverError && (
          <div className={styles.alertError} role="alert">
            <AlertCircle size={17} />
            <span>{serverError}</span>
          </div>
        )}

        <form className={styles.form} onSubmit={handleSubmit} noValidate>
          <div className={styles.field}>
            <label htmlFor="login-email" className={styles.label}>
              Correo electrónico
            </label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon}>
                <Mail size={16} />
              </span>
              <input
                id="login-email"
                name="email"
                type="email"
                autoComplete="email"
                placeholder="nombre@correo.cl"
                className={`${styles.input} ${fieldErrors.email ? styles.inputError : ''}`}
                value={email}
                onChange={(e) => {
                  const next = e.target.value;
                  setEmail(next);
                  setNeedsMfa(sanitizeEmail(next) === 'dueno@canchasmart.cl');
                  if (fieldErrors.email) {
                    setFieldErrors((prev) => ({ ...prev, email: validateEmail(next) }));
                  }
                }}
                onBlur={(e) => {
                  const clean = sanitizeEmail(e.target.value);
                  setEmail(clean);
                  setFieldErrors((prev) => ({ ...prev, email: validateEmail(clean) }));
                }}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </div>
            {fieldErrors.email && <span className={styles.errorText}>{fieldErrors.email}</span>}
          </div>

          <div className={styles.field}>
            <label htmlFor="login-password" className={styles.label}>
              Contraseña
            </label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon}>
                <Lock size={16} />
              </span>
              <input
                id="login-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Tu contraseña"
                className={`${styles.input} ${styles.inputWithToggle} ${
                  fieldErrors.password ? styles.inputError : ''
                }`}
                value={password}
                onChange={(e) => {
                  const next = e.target.value;
                  setPassword(next);
                  if (fieldErrors.password) {
                    setFieldErrors((prev) => ({
                      ...prev,
                      password: next ? '' : 'Ingresa tu contraseña.',
                    }));
                  }
                }}
                aria-invalid={Boolean(fieldErrors.password)}
              />
              <button
                type="button"
                className={styles.toggleBtn}
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {fieldErrors.password && (
              <span className={styles.errorText}>{fieldErrors.password}</span>
            )}
          </div>

          {needsMfa && (
            <div className={styles.field}>
              <label htmlFor="login-totp" className={styles.label}>
                Código de 6 dígitos de tu app autenticadora (Google Authenticator)
              </label>
              <div className={styles.inputWrap}>
                <span className={styles.inputIcon}>
                  <KeyRound size={16} />
                </span>
                <input
                  id="login-totp"
                  name="totp"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6 dígitos TOTP"
                  className={styles.input}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                />
              </div>
            </div>
          )}

          <button type="submit" className={styles.submitBtn} disabled={isSubmitting}>
            <span>{isSubmitting ? 'Validando acceso...' : 'Entrar'}</span>
            {!isSubmitting && <ArrowRight size={17} />}
          </button>
        </form>

        <div className={styles.demoRolesBox}>
          <span className={styles.demoRolesTitle}>Cuentas de prueba por rol:</span>
          <div className={styles.demoRolesRow}>
            <button type="button" className={styles.demoBtn} onClick={() => fillDemoAccount('player')}>
              Jugador
            </button>
            <button type="button" className={styles.demoBtn} onClick={() => fillDemoAccount('owner')}>
              Dueño (MFA)
            </button>
            <button type="button" className={styles.demoBtn} onClick={() => fillDemoAccount('staff')}>
              Funcionario
            </button>
          </div>
        </div>

        <footer className={styles.footer}>
          <div>
            ¿No tienes cuenta?{' '}
            <Link to="/registro">
              <strong>Crear cuenta</strong>
            </Link>
          </div>
          <div className={styles.legalLinksRow}>
            <button
              type="button"
              className={styles.inlineLinkBtn}
              onClick={() => setLegalModal({ open: true, tab: 'terms' })}
            >
              Términos y Ley 19.496
            </button>
            <span>·</span>
            <button
              type="button"
              className={styles.inlineLinkBtn}
              onClick={() => setLegalModal({ open: true, tab: 'privacy' })}
            >
              Privacidad (Ley 21.719)
            </button>
          </div>
        </footer>
      </div>

      <LegalModal
        isOpen={legalModal.open}
        initialTab={legalModal.tab}
        onClose={() => setLegalModal((prev) => ({ ...prev, open: false }))}
      />
    </AuthLayout>
  );
}
