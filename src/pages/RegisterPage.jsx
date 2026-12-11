import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail, Phone, User } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { AuthLayout } from '../components/auth/AuthLayout';
import { PasswordStrengthMeter } from '../components/auth/PasswordStrengthMeter';
import { LegalModal } from '../components/legal/LegalModal';
import {
  sanitizeEmail,
  sanitizeInput,
  validateEmail,
  validateFullName,
  validatePassword,
  validatePasswordConfirm,
  validatePhone,
} from '../utils/validators';
import styles from '../components/auth/AuthForm.module.css';

export function RegisterPage() {
  const { register } = useAuth();
  const navigate = useNavigate();

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  });
  const [acceptedLegal, setAcceptedLegal] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [legalModal, setLegalModal] = useState({ open: false, tab: 'terms' });

  const validateSingleField = (name, value, nextForm = form) => {
    switch (name) {
      case 'fullName':
        return validateFullName(value);
      case 'email':
        return validateEmail(value);
      case 'phone':
        return validatePhone(value);
      case 'password':
        return validatePassword(value);
      case 'confirmPassword':
        return validatePasswordConfirm(nextForm.password, value);
      default:
        return '';
    }
  };

  const handleFieldChange = (name, value) => {
    const nextForm = { ...form, [name]: value };
    setForm(nextForm);

    if (fieldErrors[name]) {
      setFieldErrors((prev) => ({
        ...prev,
        [name]: validateSingleField(name, value, nextForm),
      }));
    }

    if (name === 'password' && form.confirmPassword) {
      setFieldErrors((prev) => ({
        ...prev,
        confirmPassword: validatePasswordConfirm(value, form.confirmPassword),
      }));
    }
  };

  const handleFieldBlur = (name) => {
    let cleaned = form[name];
    if (name === 'email') cleaned = sanitizeEmail(cleaned);
    if (name === 'fullName' || name === 'phone') cleaned = sanitizeInput(cleaned);

    const nextForm = { ...form, [name]: cleaned };
    setForm(nextForm);
    setFieldErrors((prev) => ({
      ...prev,
      [name]: validateSingleField(name, cleaned, nextForm),
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setServerError('');

    const sanitized = {
      fullName: sanitizeInput(form.fullName),
      email: sanitizeEmail(form.email),
      phone: sanitizeInput(form.phone),
      password: form.password,
      confirmPassword: form.confirmPassword,
    };

    const errors = {
      fullName: validateFullName(sanitized.fullName),
      email: validateEmail(sanitized.email),
      phone: validatePhone(sanitized.phone),
      password: validatePassword(sanitized.password),
      confirmPassword: validatePasswordConfirm(sanitized.password, sanitized.confirmPassword),
      legal: acceptedLegal
        ? ''
        : 'Debes leer y aceptar el reglamento del recinto y la política de privacidad.',
    };

    const hasErrors = Object.values(errors).some(Boolean);
    if (hasErrors) {
      setFieldErrors(errors);
      return;
    }

    setIsSubmitting(true);
    try {
      await register({
        fullName: sanitized.fullName,
        email: sanitized.email,
        phone: sanitized.phone,
        password: sanitized.password,
        acceptedLegal,
      });
      navigate('/canchas', { replace: true });
    } catch (error) {
      setServerError(error.message || 'No se pudo completar el registro.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <AuthLayout
      sideTitle="Arma tu equipo y reserva cancha en menos de un minuto."
      sideSubtitle="Crea tu cuenta para gestionar turnos en Chillán, Chillán Viejo, San Carlos y Coihueco con pase QR personal."
    >
      <div className={styles.card}>
        <header className={styles.header}>
          <h2 className={styles.title}>Crear cuenta</h2>
          <p className={styles.subtitle}>
            Tu nombre quedará asociado a tus reservas y pases de acceso en cancha.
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
            <label htmlFor="reg-name" className={styles.label}>
              Nombre completo
            </label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon}>
                <User size={16} />
              </span>
              <input
                id="reg-name"
                type="text"
                autoComplete="name"
                placeholder="Ej. Matías Sepúlveda"
                className={`${styles.input} ${fieldErrors.fullName ? styles.inputError : ''}`}
                value={form.fullName}
                onChange={(e) => handleFieldChange('fullName', e.target.value)}
                onBlur={() => handleFieldBlur('fullName')}
                aria-invalid={Boolean(fieldErrors.fullName)}
              />
            </div>
            {fieldErrors.fullName && (
              <span className={styles.errorText}>{fieldErrors.fullName}</span>
            )}
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-email" className={styles.label}>
              Correo electrónico
            </label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon}>
                <Mail size={16} />
              </span>
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                placeholder="nombre@correo.cl"
                className={`${styles.input} ${fieldErrors.email ? styles.inputError : ''}`}
                value={form.email}
                onChange={(e) => handleFieldChange('email', e.target.value)}
                onBlur={() => handleFieldBlur('email')}
                aria-invalid={Boolean(fieldErrors.email)}
              />
            </div>
            {fieldErrors.email && <span className={styles.errorText}>{fieldErrors.email}</span>}
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-phone" className={styles.label}>
              Teléfono de contacto
            </label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon}>
                <Phone size={16} />
              </span>
              <input
                id="reg-phone"
                type="tel"
                autoComplete="tel"
                placeholder="+56 9 8421 3390 / +56 42 221 4820"
                className={`${styles.input} ${fieldErrors.phone ? styles.inputError : ''}`}
                value={form.phone}
                onChange={(e) => handleFieldChange('phone', e.target.value)}
                onBlur={() => handleFieldBlur('phone')}
                aria-invalid={Boolean(fieldErrors.phone)}
              />
            </div>
            {fieldErrors.phone && <span className={styles.errorText}>{fieldErrors.phone}</span>}
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-password" className={styles.label}>
              Contraseña
            </label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon}>
                <Lock size={16} />
              </span>
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Mínimo 8 caracteres combinados"
                className={`${styles.input} ${styles.inputWithToggle} ${
                  fieldErrors.password ? styles.inputError : ''
                }`}
                value={form.password}
                onChange={(e) => handleFieldChange('password', e.target.value)}
                onBlur={() => handleFieldBlur('password')}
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
            <PasswordStrengthMeter password={form.password} />
            {fieldErrors.password && (
              <span className={styles.errorText}>{fieldErrors.password}</span>
            )}
          </div>

          <div className={styles.field}>
            <label htmlFor="reg-confirm" className={styles.label}>
              Confirmar contraseña
            </label>
            <div className={styles.inputWrap}>
              <span className={styles.inputIcon}>
                <Lock size={16} />
              </span>
              <input
                id="reg-confirm"
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Repite tu contraseña"
                className={`${styles.input} ${styles.inputWithToggle} ${
                  fieldErrors.confirmPassword ? styles.inputError : ''
                }`}
                value={form.confirmPassword}
                onChange={(e) => handleFieldChange('confirmPassword', e.target.value)}
                onBlur={() => handleFieldBlur('confirmPassword')}
                aria-invalid={Boolean(fieldErrors.confirmPassword)}
              />
              <button
                type="button"
                className={styles.toggleBtn}
                onClick={() => setShowConfirm((prev) => !prev)}
                aria-label={showConfirm ? 'Ocultar confirmación' : 'Mostrar confirmación'}
              >
                {showConfirm ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            {fieldErrors.confirmPassword && (
              <span className={styles.errorText}>{fieldErrors.confirmPassword}</span>
            )}
          </div>

          <div className={styles.field}>
            <div
              className={`${styles.legalBox} ${fieldErrors.legal ? styles.legalBoxError : ''}`}
            >
              <label className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  className={styles.checkbox}
                  checked={acceptedLegal}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setAcceptedLegal(checked);
                    if (checked) {
                      setFieldErrors((prev) => ({ ...prev, legal: '' }));
                    }
                  }}
                />
                <span>
                  Acepto los{' '}
                  <button
                    type="button"
                    className={styles.inlineLinkBtn}
                    onClick={() => setLegalModal({ open: true, tab: 'terms' })}
                  >
                    Términos y Ley N.° 19.496
                  </button>{' '}
                  y la política de{' '}
                  <button
                    type="button"
                    className={styles.inlineLinkBtn}
                    onClick={() => setLegalModal({ open: true, tab: 'privacy' })}
                  >
                    Privacidad y Datos (Ley N.° 21.719)
                  </button>
                  .
                </span>
              </label>
            </div>
            {fieldErrors.legal && <span className={styles.errorText}>{fieldErrors.legal}</span>}
          </div>

          <button type="submit" className={styles.submitBtn} disabled={isSubmitting}>
            <span>{isSubmitting ? 'Creando cuenta...' : 'Crear cuenta'}</span>
            {!isSubmitting && <ArrowRight size={17} />}
          </button>
        </form>

        <footer className={styles.footer}>
          <div>
            ¿Ya tienes cuenta?{' '}
            <Link to="/login">
              <strong>Inicia sesión</strong>
            </Link>
          </div>
        </footer>
      </div>

      <LegalModal
        isOpen={legalModal.open}
        initialTab={legalModal.tab}
        onClose={() => setLegalModal((prev) => ({ ...prev, open: false }))}
        onAccept={() => {
          setAcceptedLegal(true);
          setFieldErrors((prev) => ({ ...prev, legal: '' }));
        }}
      />
    </AuthLayout>
  );
}
