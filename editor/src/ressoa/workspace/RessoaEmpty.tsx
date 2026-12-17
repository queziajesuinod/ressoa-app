import { Video } from "lucide-react";

// RESSOA: aviso de painel vazio, com o caminho para a etapa Vídeo.
export function RessoaEmpty({ text, onVideo }: { text: string; onVideo: () => void }) {
  return (
    <section className="ressoa-panel ressoa-empty">
      <p>{text}</p>
      <button type="button" onClick={onVideo}><Video size={14} /> Ir para Vídeo</button>
    </section>
  );
}
