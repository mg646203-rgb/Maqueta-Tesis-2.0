import { useEffect, useState } from 'react';
import { CheckCircle2, FileText, Shield, X } from 'lucide-react';
import { LEGAL_DOCUMENTS, LEGAL_UPDATED_AT, LEGAL_VERSION } from '../../legal/legalDocuments';
import styles from './LegalModal.module.css';

export function LegalModal({ isOpen, initialTab = 'terms', onClose, onAccept }) {
  const [activeTab, setActiveTab] = useState(initialTab);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const activeDoc = LEGAL_DOCUMENTS[activeTab] || LEGAL_DOCUMENTS.terms;

  return (
    <div
      className={styles.backdrop}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
      role="presentation"
    >
      <div
        className={styles.dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="legal-modal-title"
      >
        <header className={styles.header}>
          <div>
            <span className={styles.versionTag}>
              REGLAMENTO V{LEGAL_VERSION} · {LEGAL_UPDATED_AT}
            </span>
            <h2 id="legal-modal-title" className={styles.title}>
              Reglamento del Recinto y Privacidad
            </h2>
          </div>
          <button
            type="button"
            className={styles.closeBtn}
            onClick={onClose}
            aria-label="Cerrar ventana legal"
          >
            <X size={18} />
          </button>
        </header>

        <div className={styles.tabs} role="tablist" aria-label="Documentos legales">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'terms'}
            className={`${styles.tab} ${activeTab === 'terms' ? styles.tabActive : ''}`}
            onClick={() => setActiveTab('terms')}
          >
            <FileText size={15} />
            <span>Términos y Condiciones</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'privacy'}
            className={`${styles.tab} ${activeTab === 'privacy' ? styles.tabActive : ''}`}
            onClick={() => setActiveTab('privacy')}
          >
            <Shield size={15} />
            <span>Privacidad y Sensores</span>
          </button>
        </div>

        <div className={styles.body} role="tabpanel">
          <div className={styles.docIntro}>
            <h3>{activeDoc.title}</h3>
            <p>{activeDoc.subtitle}</p>
          </div>

          <div className={styles.sections}>
            {activeDoc.sections.map((section) => (
              <section key={section.heading} className={styles.section}>
                <h4>{section.heading}</h4>
                {section.body.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}
              </section>
            ))}
          </div>
        </div>

        <footer className={styles.footer}>
          <button type="button" className={styles.secondaryBtn} onClick={onClose}>
            Cerrar
          </button>
          {typeof onAccept === 'function' && (
            <button
              type="button"
              className={styles.primaryBtn}
              onClick={() => {
                onAccept();
                onClose();
              }}
            >
              <CheckCircle2 size={16} />
              <span>He leído y acepto los términos</span>
            </button>
          )}
        </footer>
      </div>
    </div>
  );
}
