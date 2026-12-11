import { Check, Circle } from 'lucide-react';
import { evaluatePasswordStrength } from '../../utils/validators';
import styles from './PasswordStrengthMeter.module.css';

const CRITERIA_LABELS = [
  { key: 'minLength', label: 'Mín. 8 caracteres' },
  { key: 'hasUpper', label: '1 mayúscula' },
  { key: 'hasLower', label: '1 minúscula' },
  { key: 'hasNumber', label: '1 número' },
  { key: 'hasSpecial', label: '1 símbolo (!@#$)' },
];

export function PasswordStrengthMeter({ password }) {
  const { score, label, tone, checks } = evaluatePasswordStrength(password);

  if (!password) {
    return null;
  }

  return (
    <div className={styles.container} aria-live="polite">
      <div className={styles.header}>
        <span className={styles.title}>Seguridad de contraseña</span>
        <span className={`${styles.badge} ${styles[`tone_${tone}`]}`}>{label}</span>
      </div>

      <div className={styles.bars} role="progressbar" aria-valuenow={score} aria-valuemin={0} aria-valuemax={4}>
        {[1, 2, 3, 4].map((segment) => (
          <span
            key={segment}
            className={`${styles.segment} ${
              score >= segment ? styles[`bar_${tone}`] : ''
            }`}
          />
        ))}
      </div>

      <ul className={styles.criteria}>
        {CRITERIA_LABELS.map(({ key, label: itemLabel }) => {
          const met = checks[key];
          return (
            <li key={key} className={`${styles.criterion} ${met ? styles.met : ''}`}>
              {met ? <Check size={12} strokeWidth={2.6} /> : <Circle size={10} />}
              <span>{itemLabel}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
