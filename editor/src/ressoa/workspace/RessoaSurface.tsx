import type { ReactNode } from "react";

// RESSOA: o mesmo conteúdo como JANELA (por cima do editor) ou como PAINEL fixo na coluna da
// esquerda (etapas do trilho). As telas do Ressoa usam isto em vez de desenhar o modal direto.

type Props = {
  embedded?: boolean;
  label: string;
  className: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
};

export function RessoaSurface({ embedded, label, className, busy, onClose, children }: Props) {
  if (embedded) {
    return (
      <section aria-label={label} className={`ressoa-panel ${className}`}>
        {children}
      </section>
    );
  }
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label={label} className={`modal ${className}`}>
        {children}
      </section>
    </div>
  );
}
