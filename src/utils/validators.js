const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
const NAME_REGEX = /^[a-zA-ZÀ-ÿ\u00f1\u00d1\s'-]{3,80}$/;
const PHONE_REGEX = /^\+?[0-9\s-]{8,16}$/;

export function sanitizeInput(value = '') {
  if (typeof value !== 'string') return '';
  return value
    .replace(/<[^>]*>?/gm, '')
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .trim();
}

export function sanitizeEmail(email = '') {
  return sanitizeInput(email).toLowerCase();
}

export function validateEmail(email) {
  const clean = sanitizeEmail(email);
  if (!clean) return 'El correo electrónico es obligatorio.';
  if (clean.length > 120) return 'El correo excede la longitud permitida.';
  if (!EMAIL_REGEX.test(clean)) {
    return 'Ingresa un correo electrónico válido (ej. nombre@dominio.cl).';
  }
  return '';
}

export function validateFullName(name) {
  const clean = sanitizeInput(name);
  if (!clean) return 'El nombre completo es obligatorio.';
  if (clean.length < 3) return 'Debe tener al menos 3 caracteres.';
  if (!NAME_REGEX.test(clean)) {
    return 'Usa solo letras, espacios, guiones o apóstrofes.';
  }
  return '';
}

export function validatePhone(phone) {
  const clean = sanitizeInput(phone);
  if (!clean) return 'El teléfono de contacto es obligatorio.';
  if (!PHONE_REGEX.test(clean)) {
    return 'Ingresa un teléfono válido (ej. +56 42 221 4820 o +56 9 8421 3390).';
  }
  return '';
}

export function evaluatePasswordStrength(password = '') {
  const checks = {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /[0-9]/.test(password),
    hasSpecial: /[^A-Za-z0-9\s]/.test(password),
  };

  const passedCount = Object.values(checks).filter(Boolean).length;

  let score = 0;
  let label = 'Muy débil';
  let tone = 'danger';

  if (password.length === 0) {
    return {
      score: 0,
      label: 'Sin ingresar',
      tone: 'neutral',
      checks,
      isStrongEnough: false,
    };
  }

  if (passedCount <= 2) {
    score = 1;
    label = 'Débil';
    tone = 'danger';
  } else if (passedCount === 3) {
    score = 2;
    label = 'Aceptable';
    tone = 'warning';
  } else if (passedCount === 4) {
    score = 3;
    label = 'Fuerte';
    tone = 'emerald';
  } else {
    score = 4;
    label = 'Muy fuerte';
    tone = 'emerald';
  }

  const isStrongEnough =
    checks.minLength &&
    checks.hasUpper &&
    checks.hasLower &&
    checks.hasNumber &&
    checks.hasSpecial;

  return {
    score,
    label,
    tone,
    checks,
    isStrongEnough,
  };
}

export function validatePassword(password) {
  if (!password) return 'La contraseña es obligatoria.';
  const { isStrongEnough } = evaluatePasswordStrength(password);
  if (!isStrongEnough) {
    return 'La contraseña debe tener al menos 8 caracteres, mayúscula, minúscula, número y símbolo.';
  }
  return '';
}

export function validatePasswordConfirm(password, confirm) {
  if (!confirm) return 'Debes confirmar tu contraseña.';
  if (password !== confirm) return 'Las contraseñas no coinciden.';
  return '';
}
