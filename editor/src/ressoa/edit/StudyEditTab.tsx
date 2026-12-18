import { Film, Sparkles, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CaptionPreview } from "../captions/CaptionPreview";
import { CAPTION_FONTS } from "../captions/textFont";
import type { ReferenceFile } from "../types";
import { CAPTION_ROLE_LABEL, deleteEditModel, loadEditModels, modelFromStudy, saveEditModel, studyCaptions, type EditModel, type StudyCaption } from "./editModels";
import { loadSavedTemplates, saveTemplate } from "../captions/applyStyle";
import { BUILT_IN_TEMPLATES } from "../captions/templates";
import { BUILT_IN_EDITS, loadSavedEdits, saveCustomEdit, type EditTemplate } from "./applyEdit";
import { similarCaption, similarEdit } from "./studyParts";
import { drawRecortePreview } from "./recortePreview";

// RESSOA: aba "Estudar edição" — a pessoa põe vídeos de referência (uma edição que quer repetir); o app tira alguns
// quadros de cada um NO COMPUTADOR e só esses quadros vão para a IA, que descreve como o vídeo foi editado e monta um
// MODELO DE EDIÇÃO (recorte: caixa, fundo, pessoa saindo da caixa, P&B, faixa de texto antigo + estilo da legenda).
// O modelo fica salvo em "Meus modelos" (aba Recorte) e pode ser usado em qualquer corte.

const MAX_REFS = 6;
const FAMILIES = [...CAPTION_FONTS.map((f) => f.family), "Noto Sans SC"];
const READING_LABELS: Record<string, string> = {
  linha_do_tempo: "Linha do tempo", enquadramento: "Enquadramento", fundo: "Fundo", pessoa: "Pessoa", cor: "Cor", texto_antigo: "Texto antigo", legenda: "Legenda",
  legendas: "Tipos de legenda", transicoes: "Transições", som: "Som", inventario: "Trecho a trecho",
};
/** Ordem na tela: a linha do tempo e o trecho a trecho primeiro. */
const READING_ORDER = ["linha_do_tempo", "inventario", "legendas", "enquadramento", "transicoes", "som", "cor", "fundo", "pessoa", "texto_antigo", "legenda"];
const readingRank = (k: string) => (READING_ORDER.includes(k) ? READING_ORDER.indexOf(k) : READING_ORDER.length);
const LOOK_LABEL: Record<string, string> = { neutro: "cor natural", "cinema-quente": "cinema quente", contraste: "contraste", frio: "frio", pb: "preto e branco" };

/** O módulo de edição em uma linha (o que ele liga). */
function editSummary(e: EditTemplate): string {
  const parts = [LOOK_LABEL[e.video.look] ?? e.video.look];
  if (e.video.zoom.enabled) parts.push(`trocas de enquadramento (${e.video.zoom.density}, ${e.video.zoom.strength})`);
  if (e.video.momentoPB) parts.push("momento P&B");
  if (e.transitions.enabled) parts.push(`até ${e.transitions.maxPerCut} acento(s) de cor (${e.transitions.style}${e.transitions.onJoins ? ", nas emendas" : ""})`);
  if (e.sounds.enabled) parts.push("efeitos sonoros");
  if (e.music.enabled) parts.push(`trilha ${e.music.mood}`);
  return parts.join(" · ");
}
const PREVIEW_W = 135;

type Props = {
  /** Usa o modelo: leva o recorte para a aba Recorte (para conferir e aplicar) e aplica a legenda. */
  onUse: (model: EditModel) => Promise<string> | string;
  /** Um quadro do corte aberto (para a prévia do recorte). */
  sampleFrame: () => Promise<string | null>;
  /** Opcional: levar o modelo para "Tudo de uma vez" (recorte + legenda + edição num clique). */
  onUseAll?: (model: EditModel) => void;
};

const clean = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

function RecorteThumb({ model, frame }: { model: EditModel; frame: HTMLImageElement | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx && model.recorte) drawRecortePreview(ctx, model.recorte, frame, null, PREVIEW_W);
  }, [model, frame]);
  if (!model.recorte) return <div className="ressoa-study__full" aria-label="Vídeo em tela cheia">Tela cheia</div>;
  return <canvas ref={canvas} width={PREVIEW_W} height={Math.round(PREVIEW_W * 16 / 9)} className="ressoa-recorte__preview ressoa-study__thumb" aria-label={`Prévia do recorte de ${model.name}`} />;
}

/** Peças que o estudo separou: cada tipo de legenda e o módulo de edição, com "já tem parecida" ou "novo". */
function PartsList({ captions, edit, kept, onCaption, onEdit }: {
  captions: StudyCaption[];
  edit: EditTemplate | null;
  kept: Set<string>;
  onCaption: (c: StudyCaption) => void;
  onEdit: (e: EditTemplate) => void;
}) {
  const knownCaptions = [...BUILT_IN_TEMPLATES, ...loadSavedTemplates()];
  const knownEdits = [...BUILT_IN_EDITS, ...loadSavedEdits()];
  const sameEdit = edit ? similarEdit(edit, knownEdits) : null;
  return (
    <section className="ressoa-study__parts" aria-label="Peças da edição">
      <h4>Peças da edição</h4>
      <p className="ressoa-yt__hint">Cada tipo de legenda e o módulo de edição que a IA achou no vídeo. Grave separado o que for novo para usar em qualquer corte.</p>
      <ul>
        {captions.map((c) => {
          const same = similarCaption(c.template, knownCaptions);
          const done = kept.has(c.template.id);
          return (
            <li key={c.template.id} className="ressoa-study__part">
              <CaptionPreview template={c.template} width={96} label={`Prévia: ${c.template.name}`} />
              <div>
                <strong>{c.role === "principal" ? "Legenda principal" : CAPTION_ROLE_LABEL[c.role]}</strong>
                {c.when && <small>{c.when}{c.role !== "principal" ? ` · ${c.perCut} por corte` : ""}</small>}
                <span className={`ressoa-study__badge${same ? "" : " ressoa-study__badge--new"}`}>{same ? `Já tem parecida: "${same.name}"` : "Tipo novo"}</span>
                <button type="button" disabled={done} onClick={() => onCaption(c)}>{done ? "Gravada em Legenda" : same ? "Gravar mesmo assim" : "Gravar em Legenda"}</button>
              </div>
            </li>
          );
        })}
        {edit && (
          <li className="ressoa-study__part">
            <div className="ressoa-study__edit-icon" aria-hidden="true">Edição</div>
            <div>
              <strong>Módulo de edição</strong>
              <small>{editSummary(edit)}</small>
              <span className={`ressoa-study__badge${sameEdit ? "" : " ressoa-study__badge--new"}`}>{sameEdit ? `Já tem parecida: "${sameEdit.name}"` : "Módulo novo"}</span>
              <button type="button" disabled={kept.has(edit.id)} onClick={() => onEdit(edit)}>{kept.has(edit.id) ? "Gravada em Edição" : sameEdit ? "Gravar mesmo assim" : "Gravar em Edição"}</button>
            </div>
          </li>
        )}
      </ul>
    </section>
  );
}

export function StudyEditTab({ onUse, sampleFrame, onUseAll }: Props) {
  const api = window.ressoaAPI;
  const [refs, setRefs] = useState<ReferenceFile[]>([]);
  const [notes, setNotes] = useState("");
  const [studying, setStudying] = useState(false);
  const [result, setResult] = useState<{ model: EditModel; captions: StudyCaption[]; reading: Record<string, string>; images: number; videos: number } | null>(null);
  // Peças já gravadas separadamente (legendas em Legendas, módulo em Edição).
  const [kept, setKept] = useState<Set<string>>(new Set());
  const [saved, setSaved] = useState<EditModel[]>(() => loadEditModels());
  const [frame, setFrame] = useState<HTMLImageElement | null>(null);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const sample = useRef(sampleFrame);

  useEffect(() => {
    let alive = true;
    sample.current().then((jpeg) => {
      if (!alive || !jpeg) return;
      const img = new Image();
      img.onload = () => { if (alive) setFrame(img); };
      img.src = `data:image/jpeg;base64,${jpeg}`;
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!api) return <p className="ressoa-yt__hint">O Estudar edição precisa do app instalado.</p>;

  async function addReferences() {
    setMessage("");
    try {
      const picked = await api!.chooseReferences();
      setRefs((list) => [...list, ...picked.filter((p) => !list.some((r) => r.path === p.path))].slice(0, MAX_REFS));
    } catch (err) {
      setMessage(clean(err));
    }
  }

  async function study() {
    if (running.current || !refs.length) return;
    running.current = true;
    setStudying(true);
    setMessage("");
    setResult(null);
    try {
      const r = await api!.studyEdit({ references: refs.map((x) => x.path), notes, fonts: FAMILIES });
      const videos = r.videos ?? 0;
      const model = modelFromStudy(r.template);
      setResult({ model, captions: studyCaptions(r.template, model.id, model.name), reading: r.reading ?? {}, images: r.images, videos });
      setKept(new Set());
      setMessage(`Estudo pronto: a IA ${videos ? `assistiu ${videos} vídeo(s) inteiro(s) e ` : ""}viu ${r.images} folha(s) de quadros do começo ao fim. Confira, dê um nome e salve ou use agora.`);
    } catch (err) {
      setMessage(clean(err));
    } finally {
      running.current = false;
      setStudying(false);
    }
  }

  function save(model: EditModel) {
    setSaved(saveEditModel(model));
    setMessage(`"${model.name}" salvo em Meus modelos (aparece também na aba Recorte).`);
  }

  async function use(model: EditModel) {
    setMessage("");
    try {
      setSaved(saveEditModel(model));
      setMessage(await onUse(model));
    } catch (err) {
      setMessage(clean(err));
    }
  }

  function keepCaption(c: StudyCaption) {
    saveTemplate(c.template);
    setKept((k) => new Set(k).add(c.template.id));
    setMessage(`Legenda "${c.template.name}" gravada em Legenda › Meus modelos.`);
  }

  function keepEdit(e: EditTemplate) {
    saveCustomEdit(e);
    setKept((k) => new Set(k).add(e.id));
    setMessage(`Edição "${e.name}" gravada: aparece em Edição › Modelo de edição.`);
  }

  const rename = (name: string) => setResult((r) => (r ? { ...r, model: { ...r.model, name, legenda: r.model.legenda ? { ...r.model.legenda, name } : null } } : r));

  return (
    <div className="ressoa-cap__grid ressoa-study">
      <fieldset className="ressoa-cap__group">
        <legend>Vídeos de referência</legend>
        <p className="ressoa-yt__hint">Ponha vídeos com a edição que você quer repetir (até {MAX_REFS}). A IA estuda o vídeo INTEIRO: o app prepara aqui no computador uma cópia pequena do vídeo (até 3 min), quadros do começo ao fim e as trocas de cena; só isso vai para a IA, que descreve como foi editado, trecho por trecho, e monta um modelo pronto. Usa créditos de IA.</p>
        {refs.length > 0 && (
          <ul className="ressoa-study__refs">
            {refs.map((r) => (
              <li key={r.path}>
                <Film size={14} aria-hidden="true" /> <span title={r.path}>{r.name}</span>
                <button type="button" aria-label={`Tirar ${r.name}`} disabled={studying} onClick={() => setRefs((list) => list.filter((x) => x.path !== r.path))}><X size={14} /></button>
              </li>
            ))}
          </ul>
        )}
        <button type="button" disabled={studying || refs.length >= MAX_REFS} onClick={() => void addReferences()}>Adicionar vídeos</button>
        <label>O que a IA deve notar (opcional)
          <textarea rows={3} maxLength={4000} value={notes} disabled={studying} placeholder="Ex.: a pessoa sai por cima do cartão; o fundo é azul; a legenda fica embaixo do vídeo, dentro do cartão."
            onChange={(e) => setNotes(e.target.value)} />
        </label>
        <div className="ressoa-ov__actions">
          <button type="button" className="primary" disabled={studying || !refs.length} onClick={() => void study()}>
            <Sparkles size={14} /> {studying ? "Estudando… (2 a 5 min)" : "Estudar edição"}
          </button>
          {studying && <button type="button" onClick={() => void api.cancelStudy()}>Cancelar</button>}
        </div>
        {message && <p className="ressoa-yt__hint" role="status">{message}</p>}
      </fieldset>

      {result && (
        <fieldset className="ressoa-cap__group ressoa-study__result">
          <legend>Modelo criado</legend>
          <label>Nome
            <input value={result.model.name} maxLength={60} onChange={(e) => rename(e.target.value)} />
          </label>
          {result.model.description && <p className="ressoa-yt__hint">{result.model.description}</p>}
          {result.model.recorte?.span && <p className="ressoa-yt__hint">Caixa só de {Math.round(result.model.recorte.span.start * 100)}% a {Math.round(result.model.recorte.span.end * 100)}% de cada corte; fora disso, tela cheia.</p>}
          <div className="ressoa-study__previews">
            <RecorteThumb model={result.model} frame={frame} />
            {result.model.legenda && <CaptionPreview template={result.model.legenda} width={150} label="Prévia da legenda do modelo" />}
          </div>
          <PartsList captions={result.captions} edit={result.model.edit} kept={kept} onCaption={keepCaption} onEdit={keepEdit} />
          <dl className="ressoa-study__reading">
            {Object.entries(result.reading).filter(([, v]) => typeof v === "string" && v).sort(([a], [b]) => readingRank(a) - readingRank(b)).slice(0, 12).map(([k, v]) => (
              <div key={k}><dt>{READING_LABELS[k] ?? k}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <div className="ressoa-ov__actions">
            <button type="button" className="primary" onClick={() => void use(result.model)}>Usar agora</button>
            {onUseAll && <button type="button" title="Recorte, legenda e edição (zoom, cor, transições, sons e trilha) aplicados juntos" onClick={() => { save(result.model); onUseAll(result.model); }}>Usar tudo de uma vez</button>}
            <button type="button" onClick={() => save(result.model)}>Salvar modelo</button>
          </div>
        </fieldset>
      )}

      <fieldset className="ressoa-cap__group">
        <legend>Meus modelos</legend>
        {saved.length ? (
          <ul className="ressoa-study__models">
            {saved.map((m) => (
              <li key={m.id}>
                <RecorteThumb model={m} frame={frame} />
                <div>
                  <strong>{m.name}</strong>
                  {m.description && <p className="ressoa-yt__hint">{m.description}</p>}
                  <div className="ressoa-ov__actions">
                    <button type="button" className="primary" onClick={() => void use(m)}>Usar</button>
                    <button type="button" aria-label={`Apagar ${m.name}`} onClick={() => setSaved(deleteEditModel(m.id))}><Trash2 size={14} /></button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        ) : <p className="ressoa-yt__hint">Nenhum modelo ainda. Estude um vídeo de referência para criar o primeiro.</p>}
      </fieldset>
    </div>
  );
}
