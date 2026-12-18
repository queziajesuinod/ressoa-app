import { Captions, Clapperboard, Scissors, Upload, Video, Wrench } from "lucide-react";

// RESSOA: trilho de etapas da criação de Reels/Shorts (esquerda). "Ferramentas" guarda as abas do editor.

export type RessoaStep = "video" | "cortes" | "legenda" | "edicao" | "publicar" | "ferramentas";

const STEPS: { id: RessoaStep; label: string; Icon: typeof Video }[] = [
  { id: "video", label: "Vídeo", Icon: Video },
  { id: "cortes", label: "Cortes", Icon: Scissors },
  { id: "legenda", label: "Legenda", Icon: Captions },
  { id: "edicao", label: "Edição", Icon: Clapperboard },
  { id: "publicar", label: "Publicar", Icon: Upload },
];

type Props = {
  step: RessoaStep;
  onStep: (step: RessoaStep) => void;
  pending?: number;
  /** Algo da etapa Vídeo rodando (abrir, baixar, cortes, transcrição): mostra mesmo com a tela fechada. */
  working?: boolean;
};

export function RessoaRail({ step, onStep, pending = 0, working = false }: Props) {
  return (
    <nav className="ressoa-rail" aria-label="Etapas do Ressoa">
      {STEPS.map(({ id, label, Icon }, i) => (
        <button
          key={id}
          type="button"
          className={step === id ? "active" : ""}
          aria-current={step === id ? "step" : undefined}
          onClick={() => onStep(id)}
        >
          <Icon size={19} aria-hidden="true" />
          <span>{i + 1} {label}</span>
          {id === "video" && working && <em className="ressoa-rail__working" role="status" aria-label="Trabalhando — abra para ver o andamento" title="Trabalhando — clique para ver o andamento" />}
          {id === "cortes" && pending > 0 && <em className="ressoa-rail__badge" aria-label={`${pending} cortes para revisar`}>{pending}</em>}
        </button>
      ))}
      <span className="ressoa-rail__spacer" />
      <button type="button" className={step === "ferramentas" ? "active" : ""} onClick={() => onStep("ferramentas")} title="Mídia, áudio, texto, figurinhas, efeitos do editor">
        <Wrench size={17} aria-hidden="true" />
        <span>Ferramentas</span>
      </button>
    </nav>
  );
}
