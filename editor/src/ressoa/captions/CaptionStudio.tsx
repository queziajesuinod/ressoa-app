import { useMemo, useRef, useState } from "react";
import { RessoaSurface } from "../workspace/RessoaSurface";
import { X } from "lucide-react";
import type { CaptionEditsData, ReferenceFile } from "../types";
import { finalEmphasis, type CaptionWord } from "./engine";
import { CAPTION_FONTS } from "./textFont";
import { BUILT_IN_TEMPLATES, normalizeTemplate, type CaptionTemplate } from "./templates";
import type { StyleScope } from "./applyStyle";
import { CaptionPreview } from "./CaptionPreview";
import { AddFonts, FontOptions } from "./FontPicker";

// RESSOA (Fase 5): tela "Legendas". Aba Estilo = um modelo para a transcrição inteira, editável em
// massa; aba Palavras = destaque e correção palavra por palavra; aba Modelos de animação = galeria
// com prévia animada de cada modelo; aba Referências = a IA estuda vídeos/imagens + ideias e cria um modelo.

type Tab = "estilo" | "palavras" | "modelos" | "referencias";

type Props = {
  videoName: string;
  /** Palavras do timeline aberto (para a aba Palavras). */
  words: CaptionWord[];
  initialTemplate: CaptionTemplate;
  savedTemplates: CaptionTemplate[];
  initialEdits: CaptionEditsData;
  onClose: () => void;
  /** `trechos`: a legenda vai só nos trechos que a IA escolhe em cada corte (o resto fica com a do projeto). */
  onApply: (template: CaptionTemplate, scope: StyleScope, edits: CaptionEditsData, trechos?: { max: number }) => Promise<string>;
  onSaveTemplate: (template: CaptionTemplate) => CaptionTemplate[];
  onDeleteTemplate: (id: string) => CaptionTemplate[];
  onChooseReferences: () => Promise<ReferenceFile[]>;
  onStudy: (request: { references: string[]; notes: string; base?: CaptionTemplate; fonts: string[] }) => Promise<{ template: unknown; reading: Record<string, string>; images: number }>;
  onCancelStudy: () => void;
  /** Desenha como painel fixo (etapa do trilho) em vez de janela. */
  embedded?: boolean;
};

const READING_LABELS: [string, string][] = [
  ["letra", "Letra"], ["destaque", "Destaque"], ["tamanho_posicao", "Tamanho e posição"], ["cor", "Cor"], ["ritmo", "Ritmo"], ["entrada", "Entrada"],
];
const MAX_REFS = 6;

const FAMILIES = [...CAPTION_FONTS.map((f) => f.family), "Noto Sans SC"];
const ENTRANCES: [CaptionTemplate["animation"]["entrance"], string][] = [
  ["corte", "Corte seco"], ["desfoque", "Desfoque → nítido"], ["fade", "Aparecer"], ["pop", "Pop"], ["sobe", "Subir"],
  ["mola", "Mola (passa do ponto e assenta)"], ["voar", "Voar (desliza do lado)"], ["giro", "Giro (gira e assenta)"],
  ["elastico", "Elástico (quica duas vezes)"], ["queda", "Queda (cai no lugar)"],
];
/** Zonas prontas da legenda (fração da altura; dentro da área segura do Reels/Shorts). */
const ZONES: [string, number][] = [["Topo", 0.24], ["Centro", 0.5], ["Faixa", 0.63], ["Rodapé", 0.78]];
type ShadowKind = "nenhuma" | "suave" | "dura";
const SHADOWS: Record<ShadowKind, CaptionTemplate["shadow"]> = {
  nenhuma: null,
  suave: { color: "#0000008C", blur: 14, offsetY: 4 },
  dura: { color: "#000000", blur: 0, offsetY: 6, offsetX: 5 },
};
const shadowKind = (s: CaptionTemplate["shadow"]): ShadowKind => (!s ? "nenhuma" : s.blur <= 1 && (s.offsetX ?? 0) !== 0 ? "dura" : "suave");

/** Cor opcional: caixa marcada = usa a cor; desmarcada = null. */
function ColorToggle({ label, value, fallback, onChange }: { label: string; value: string | null; fallback: string; onChange: (v: string | null) => void }) {
  return (
    <label>
      <input type="checkbox" checked={!!value} onChange={(e) => onChange(e.target.checked ? fallback.slice(0, 7) : null)} />
      {label}
      {value && <input type="color" aria-label={label} value={value.slice(0, 7)} onChange={(e) => onChange(e.target.value)} />}
    </label>
  );
}
const EXITS: [CaptionTemplate["animation"]["exit"], string][] = [
  ["corte", "Corte seco"], ["fade", "Some suavemente"], ["rapida", "Rápida (só quando há respiro)"],
];
/** Entre uma palavra e a próxima no mesmo bloco: 2 quadros a 30 fps. */
const STAGGER_SECONDS = 0.067;

export function CaptionStudio({
  videoName, words, initialTemplate, savedTemplates, initialEdits, onClose, onApply, onSaveTemplate, onDeleteTemplate,
  onChooseReferences, onStudy, onCancelStudy, embedded,
}: Props) {
  const [tab, setTab] = useState<Tab>("estilo");
  const [template, setTemplate] = useState<CaptionTemplate>(initialTemplate);
  const [saved, setSaved] = useState(savedTemplates);
  const [edits, setEdits] = useState<CaptionEditsData>(initialEdits);
  const [scope, setScope] = useState<StyleScope>("cortes");
  // Onde: na fala inteira ou só em trechos que a IA escolhe (quantos por corte).
  const [parts, setParts] = useState<"tudo" | "trechos">("tudo");
  const [perCut, setPerCut] = useState(2);
  const [editing, setEditing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  // Aba Referências
  const [refs, setRefs] = useState<ReferenceFile[]>([]);
  const [notes, setNotes] = useState("");
  const [refine, setRefine] = useState(false);
  const [studying, setStudying] = useState(false);
  const [study, setStudy] = useState<{ template: CaptionTemplate; reading: Record<string, string> } | null>(null);

  const all = [...BUILT_IN_TEMPLATES, ...saved];
  const shown = useMemo(() => words.map((w) => ({ ...w, word: edits.corrections[w.key] ?? w.word })), [words, edits.corrections]);
  const emphasis = useMemo(() => finalEmphasis(shown, template, edits), [shown, template, edits]);

  const set = (patch: unknown) => setTemplate((t) => normalizeTemplate({ ...t, ...(patch as object), id: t.id, name: t.name }, t));
  const setFont = (which: "base" | "emphasis", patch: Partial<CaptionTemplate["fonts"]["base"]>) =>
    set({ fonts: { ...template.fonts, [which]: { ...template.fonts[which], ...patch } } });

  function toggleEmphasis(key: string) {
    setEdits((e) => {
      const on = new Set(e.emphasisOn);
      const off = new Set(e.emphasisOff);
      if (emphasis.has(key)) {
        on.delete(key);
        off.add(key);
      } else {
        off.delete(key);
        on.add(key);
      }
      return { ...e, emphasisOn: [...on], emphasisOff: [...off] };
    });
  }

  function correct(key: string, text: string) {
    setEditing(null);
    const clean = text.trim().slice(0, 60);
    setEdits((e) => {
      const corrections = { ...e.corrections };
      const original = words.find((w) => w.key === key)?.word;
      if (!clean || clean === original) delete corrections[key];
      else corrections[key] = clean;
      return { ...e, corrections };
    });
  }

  async function apply() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      setMessage(await onApply(template, scope, edits, parts === "trechos" ? { max: perCut } : undefined));
    } catch (err) {
      setMessage(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  async function addReferences() {
    const picked = await onChooseReferences();
    setRefs((list) => [...list, ...picked.filter((p) => !list.some((r) => r.path === p.path))].slice(0, MAX_REFS));
  }

  async function runStudy() {
    if (running.current || !refs.length) return;
    running.current = true;
    setStudying(true);
    setMessage("");
    try {
      const base = refine ? template : undefined;
      const result = await onStudy({ references: refs.map((r) => r.path), notes, base, fonts: FAMILIES });
      const studied = normalizeTemplate(
        { ...(result.template as object), id: `ref-${Date.now().toString(36)}` },
        base ?? BUILT_IN_TEMPLATES[0],
      );
      setStudy({ template: { ...studied, description: studied.description || `Criado de ${refs.length} referência(s)` }, reading: result.reading ?? {} });
      setMessage(`Estudo pronto (${result.images} quadro(s) analisados). Confira a prévia.`);
    } catch (err) {
      setMessage(err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(err));
    } finally {
      running.current = false;
      setStudying(false);
    }
  }

  function saveAs() {
    const name = template.name.trim() || "Meu modelo";
    const copy = normalizeTemplate({ ...template, id: `meu-${Date.now().toString(36)}`, name }, template);
    setSaved(onSaveTemplate(copy));
    setTemplate(copy);
    setMessage(`Modelo "${name}" salvo.`);
  }

  return (
    <RessoaSurface embedded={embedded} label="Legendas" className="ressoa-yt ressoa-cap" busy={busy} onClose={onClose}>
        <header>
          <h2>Legendas — {videoName}</h2>
          <button aria-label="Fechar" onClick={onClose}><X size={18} /></button>
        </header>
        <nav className="ressoa-cap__tabs" role="tablist">
          {([["estilo", "Estilo"], ["palavras", "Palavras"], ["modelos", "Modelos de animação"], ["referencias", "Referências"]] as const).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? "active" : ""}
              disabled={studying}
              onClick={() => setTab(id)}
            >{label}</button>
          ))}
        </nav>

        <div className="modal-body ressoa-yt__body ressoa-cap__body">
          {tab === "referencias" && (
            <>
              <p className="ressoa-yt__hint">
                Coloque vídeos ou imagens com o estilo de legenda que você quer e escreva suas ideias. O Ressoa tira quadros
                aqui no computador (uma visão geral e a entrada das palavras quadro a quadro) e a IA estuda e monta um modelo.
                Usa créditos de IA. Para <strong>treinar</strong> um modelo, estude de novo com mais referências marcando “Refinar”.
              </p>
              <div className="ressoa-cap__refs">
                {refs.map((r) => (
                  <span key={r.path} className="ressoa-cap__ref">
                    {r.kind === "video" ? "🎬" : "🖼️"} {r.name}
                    <button type="button" aria-label={`Remover ${r.name}`} disabled={studying} onClick={() => setRefs((l) => l.filter((x) => x.path !== r.path))}>×</button>
                  </span>
                ))}
                <button type="button" disabled={studying || refs.length >= MAX_REFS} onClick={() => void addReferences()}>Adicionar referências</button>
              </div>
              <label className="ressoa-yt__field">
                <span>Ideias de edição e animação</span>
                <textarea
                  rows={4}
                  maxLength={4000}
                  value={notes}
                  disabled={studying}
                  placeholder="Ex.: palavra forte em serifa itálica e maior; palavras aparecendo uma a uma no centro; nada de caixa colorida; frases curtas."
                  onChange={(e) => setNotes(e.target.value)}
                />
              </label>
              <label className="ressoa-cap__inline">
                <input type="checkbox" checked={refine} disabled={studying} onChange={(e) => setRefine(e.target.checked)} />
                Refinar o modelo atual (“{template.name}”) em vez de começar do zero
              </label>
              <div className="ressoa-cap__actions">
                {studying
                  ? <button type="button" onClick={onCancelStudy}>Cancelar estudo</button>
                  : <button type="button" className="primary" disabled={!refs.length} onClick={() => void runStudy()}>Estudar com a IA</button>}
                {studying && <span className="ressoa-yt__hint" role="status">Tirando quadros e estudando as referências…</span>}
              </div>

              {study && (
                <div className="ressoa-cap__study">
                  <CaptionPreview template={study.template} width={180} label="Prévia do modelo criado das referências" />
                  <div>
                    <dl className="ressoa-cap__reading">
                      {READING_LABELS.filter(([k]) => study.reading[k]).map(([k, label]) => (
                        <div key={k}><dt>{label}</dt><dd>{study.reading[k]}</dd></div>
                      ))}
                    </dl>
                    <p className="ressoa-yt__hint">Fontes: {study.template.fonts.base.family} (padrão) + {study.template.fonts.emphasis.family} (destaque).</p>
                    <div className="ressoa-cap__save">
                      <input aria-label="Nome do modelo criado" value={study.template.name}
                        onChange={(e) => setStudy((s) => (s ? { ...s, template: { ...s.template, name: e.target.value.slice(0, 60) } } : s))} />
                      <button type="button" onClick={() => {
                        setSaved(onSaveTemplate(study.template));
                        setMessage(`Modelo "${study.template.name}" salvo.`);
                      }}>Salvar modelo</button>
                      <button type="button" className="primary" onClick={() => { setTemplate(study.template); setTab("estilo"); }}>Usar e ajustar</button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "modelos" && (
            <>
              <p className="ressoa-yt__hint">Cada modelo animando uma frase de exemplo. “Usar” leva o modelo para a aba Estilo, onde dá para ajustar e aplicar.</p>
              <div className="ressoa-cap__gallery">
                {all.map((t) => (
                  <article key={t.id} className={`ressoa-cap__card${t.id === template.id ? " is-current" : ""}`}>
                    <CaptionPreview template={t} width={150} />
                    <h3>{t.name}{t.builtIn ? "" : " (seu)"}</h3>
                    <p>{t.fonts.base.family} + {t.fonts.emphasis.family}</p>
                    <div className="ressoa-cap__card-actions">
                      <button type="button" className="primary" onClick={() => { setTemplate(t); setTab("estilo"); }}>Usar</button>
                      {!t.builtIn && (
                        <button type="button" onClick={() => {
                          setSaved(onDeleteTemplate(t.id));
                          setMessage(`Modelo "${t.name}" excluído.`);
                        }}>Excluir</button>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            </>
          )}

          {tab === "estilo" && (
            <div className="ressoa-cap__style">
            <aside className="ressoa-cap__live">
              <CaptionPreview template={template} width={200} label="Prévia ao vivo do modelo em edição" />
              <span className="ressoa-yt__hint">Prévia ao vivo</span>
            </aside>
            <div>
              <label className="ressoa-yt__field">
                <span>Modelo</span>
                <select value={template.id} disabled={busy} onChange={(e) => {
                  const next = all.find((t) => t.id === e.target.value);
                  if (next) setTemplate(next);
                }}>
                  {!all.some((t) => t.id === template.id) && <option value={template.id}>{template.name} (em uso)</option>}
                  {all.map((t) => <option key={t.id} value={t.id}>{t.name}{t.builtIn ? "" : " (seu)"}</option>)}
                </select>
              </label>
              <p className="ressoa-yt__hint">{template.description}</p>

              <div className="ressoa-cap__grid">
                <fieldset className="ressoa-cap__group">
                  <legend>Fonte padrão</legend>
                  <select aria-label="Família da fonte padrão" value={template.fonts.base.family} onChange={(e) => setFont("base", { family: e.target.value })}>
                    <FontOptions current={template.fonts.base.family} />
                  </select>
                  <label>Peso <input type="number" min={100} max={900} step={100} value={template.fonts.base.weight} onChange={(e) => setFont("base", { weight: Number(e.target.value) })} /></label>
                  <label>Cor <input type="color" value={template.fonts.base.color.slice(0, 7)} onChange={(e) => setFont("base", { color: e.target.value })} /></label>
                </fieldset>
                <fieldset className="ressoa-cap__group">
                  <legend>Fonte de destaque</legend>
                  <select aria-label="Família da fonte de destaque" value={template.fonts.emphasis.family} onChange={(e) => setFont("emphasis", { family: e.target.value })}>
                    <FontOptions current={template.fonts.emphasis.family} />
                  </select>
                  <label>Peso <input type="number" min={100} max={900} step={100} value={template.fonts.emphasis.weight} onChange={(e) => setFont("emphasis", { weight: Number(e.target.value) })} /></label>
                  <label>Cor <input type="color" value={template.fonts.emphasis.color.slice(0, 7)} onChange={(e) => setFont("emphasis", { color: e.target.value })} /></label>
                  <label><input type="checkbox" checked={template.fonts.emphasis.italic} onChange={(e) => setFont("emphasis", { italic: e.target.checked })} /> Itálico</label>
                  <AddFonts disabled={busy} />
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Tamanho e letras</legend>
                  <label>Texto <input type="number" min={24} max={220} value={template.sizes.body} onChange={(e) => set({ sizes: { ...template.sizes, body: Number(e.target.value) } })} /></label>
                  <label>Destaque × <input type="number" min={0.5} max={3} step={0.1} value={template.sizes.emphasisScale} onChange={(e) => set({ sizes: { ...template.sizes, emphasisScale: Number(e.target.value) } })} /></label>
                  <label>Ligação × <input type="number" min={0.3} max={1.5} step={0.05} value={template.sizes.connectorScale} onChange={(e) => set({ sizes: { ...template.sizes, connectorScale: Number(e.target.value) } })} /></label>
                  <label>Letras
                    <select value={template.textCase} onChange={(e) => set({ textCase: e.target.value })}>
                      <option value="original">Como foi falado</option>
                      <option value="minusculas">minúsculas</option>
                      <option value="maiusculas">MAIÚSCULAS</option>
                    </select>
                  </label>
                  <label>Espaço entre letras <input type="range" min={-0.1} max={0.3} step={0.01} value={template.letterSpacing} onChange={(e) => set({ letterSpacing: Number(e.target.value) })} /></label>
                  <label>Espaço entre palavras <input type="range" min={0.1} max={1} step={0.02} value={template.wordSpacing ?? 0.26} onChange={(e) => set({ wordSpacing: Number(e.target.value) })} /></label>
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Posição e blocos</legend>
                  <div className="ressoa-yt__types ressoa-cap__zones" role="group" aria-label="Zona da legenda">
                    {ZONES.map(([label, y]) => (
                      <button key={label} type="button" className={Math.abs(template.positionY - y) < 0.015 ? "active" : ""} onClick={() => set({ positionY: y })}>{label}</button>
                    ))}
                  </div>
                  <label>Altura <input type="range" min={0.12} max={0.86} step={0.01} value={template.positionY} onChange={(e) => set({ positionY: Number(e.target.value) })} /> {Math.round(template.positionY * 100)}%</label>
                  <label>Layout
                    <select value={template.layout} onChange={(e) => set({ layout: e.target.value })}>
                      <option value="empilhado">Empilhado (uma palavra por linha)</option>
                      <option value="espalhado">Espalhado (duas colunas)</option>
                      <option value="cascata">Cascata (grupos em zigue-zague, descendo)</option>
                      <option value="comparacao">Comparação (dois rótulos com uma linha entre eles)</option>
                      <option value="linha">Em linha</option>
                    </select>
                  </label>
                  <label>Alinhamento
                    <select value={template.align ?? "centro"} disabled={template.layout === "espalhado" || template.layout === "cascata" || template.layout === "comparacao"} onChange={(e) => set({ align: e.target.value })}>
                      <option value="centro">Centro</option>
                      <option value="esquerda">Esquerda</option>
                      <option value="direita">Direita</option>
                    </select>
                  </label>
                  <label>Largura da linha <input type="range" min={0.3} max={0.9} step={0.02} value={template.maxLineWidth} onChange={(e) => set({ maxLineWidth: Number(e.target.value) })} /> {Math.round(template.maxLineWidth * 100)}%</label>
                  <label>Espaço entre linhas <input type="range" min={0.7} max={1.8} step={0.05} value={template.lineSpacing ?? 1} onChange={(e) => set({ lineSpacing: Number(e.target.value) })} /></label>
                  <label>Palavras por bloco <input type="number" min={1} max={12} value={template.grouping.maxWords} onChange={(e) => set({ grouping: { ...template.grouping, maxWords: Number(e.target.value) } })} /></label>
                  <label>Pausa que fecha o bloco (s) <input type="number" min={0.15} max={2} step={0.05} value={template.grouping.pauseSeconds} onChange={(e) => set({ grouping: { ...template.grouping, pauseSeconds: Number(e.target.value) } })} /></label>
                  <label>Tempo máximo na tela (s) <input type="number" min={0.4} max={6} step={0.1} value={template.grouping.maxSeconds} onChange={(e) => set({ grouping: { ...template.grouping, maxSeconds: Number(e.target.value) } })} /></label>
                  <label><input type="checkbox" checked={template.grouping.emphasisAlone} onChange={(e) => set({ grouping: { ...template.grouping, emphasisAlone: e.target.checked } })} /> Destaque sozinho no bloco</label>
                  <label><input type="checkbox" checked={template.avoidFace !== false} onChange={(e) => set({ avoidFace: e.target.checked })} /> A legenda sai de cima do rosto de quem fala</label>
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Palavra falada</legend>
                  <label>Realce
                    <select value={template.highlight?.mode ?? "nenhum"} onChange={(e) => {
                      const mode = e.target.value;
                      if (mode === "nenhum") set({ highlight: null });
                      else set({ highlight: { mode, color: template.highlight?.color ?? (template.highlight?.box ? null : template.fonts.emphasis.color), box: template.highlight?.box ?? null } });
                    }}>
                      <option value="nenhum">Nenhum</option>
                      <option value="atual">Só a palavra que está sendo dita</option>
                      <option value="acumula">Acende e fica acesa</option>
                    </select>
                  </label>
                  {template.highlight && (
                    <>
                      <ColorToggle label="Cor da palavra falada" value={template.highlight.color} fallback={template.fonts.emphasis.color}
                        onChange={(color) => set({ highlight: { ...template.highlight, color } })} />
                      <ColorToggle label="Caixa atrás da palavra falada" value={template.highlight.box} fallback="#E0218A"
                        onChange={(box) => set({ highlight: { ...template.highlight, box } })} />
                    </>
                  )}
                  <label><input type="checkbox" checked={template.animation.karaoke} onChange={(e) => set({ animation: { ...template.animation, karaoke: e.target.checked, reveal: e.target.checked ? "bloco" : template.animation.reveal } })} /> Karaokê: o bloco aparece apagado e cada palavra acende quando é falada</label>
                  {template.animation.karaoke && (
                    <label>Palavras ainda não ditas <input type="range" min={0.1} max={0.9} step={0.05} value={template.animation.dimOpacity} onChange={(e) => set({ animation: { ...template.animation, dimOpacity: Number(e.target.value) } })} /> {Math.round(template.animation.dimOpacity * 100)}%</label>
                  )}
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Animação</legend>
                  <label>Entrada
                    <select value={template.animation.entrance} onChange={(e) => set({ animation: { ...template.animation, entrance: e.target.value, duration: template.animation.duration || 0.2 } })}>
                      {ENTRANCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  {template.animation.entrance !== "corte" && (
                    <label>Duração da entrada (s) <input type="number" min={0.05} max={1} step={0.02} value={template.animation.duration} onChange={(e) => set({ animation: { ...template.animation, duration: Number(e.target.value) } })} /></label>
                  )}
                  <label><input type="checkbox" checked={template.animation.reveal === "palavra"} onChange={(e) => set({ animation: { ...template.animation, reveal: e.target.checked ? "palavra" : "bloco" } })} /> Cada palavra aparece quando é falada</label>
                  <label>Saída
                    <select value={template.animation.exit} onChange={(e) => set({ animation: { ...template.animation, exit: e.target.value } })}>
                      {EXITS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  {template.animation.reveal === "bloco" && !template.animation.karaoke && (
                    <label><input type="checkbox" checked={(template.animation.stagger ?? 0) > 0} onChange={(e) => set({ animation: { ...template.animation, stagger: e.target.checked ? STAGGER_SECONDS : 0 } })} /> As palavras do bloco entram uma depois da outra</label>
                  )}
                  <label><input type="checkbox" checked={!!template.animation.followVolume} onChange={(e) => set({ animation: { ...template.animation, followVolume: e.target.checked } })} /> A força da entrada acompanha o volume da voz</label>
                  <label><input type="checkbox" checked={template.animation.paceToSpeech !== false} onChange={(e) => set({ animation: { ...template.animation, paceToSpeech: e.target.checked } })} /> Quem fala rápido: entrada mais curta</label>
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Destaques</legend>
                  <label>Destaques por corte <input type="number" min={0} max={12} value={template.emphasisPerCut} onChange={(e) => set({ emphasisPerCut: Number(e.target.value) })} /></label>
                  <label><input type="checkbox" checked={!!template.emphasizeNumbers} onChange={(e) => set({ emphasizeNumbers: e.target.checked })} /> Números viram destaque (“3”, “mil”, “doze”)</label>
                  <label>
                    <input type="checkbox" checked={!!template.punch} onChange={(e) => set({ punch: e.target.checked ? { color: "#C6FF00", scale: Math.max(1.4, template.sizes.emphasisScale + 0.3) } : null })} />
                    Palavra-soco: o destaque dito mais alto do corte, maior e em outra cor
                    {template.punch && <input type="color" aria-label="Cor da palavra-soco" value={template.punch.color.slice(0, 7)} onChange={(e) => set({ punch: { ...template.punch, color: e.target.value } })} />}
                  </label>
                  {template.punch && (
                    <label>Tamanho do soco × <input type="number" min={0.8} max={3.5} step={0.1} value={template.punch.scale} onChange={(e) => set({ punch: { ...template.punch, scale: Number(e.target.value) } })} /></label>
                  )}
                  <label>
                    <input type="checkbox" checked={!!template.colorCycle} onChange={(e) => set({ colorCycle: e.target.checked ? { colors: ["#2EE6D6", "#FF4FA3", "#C6FF00"], target: "destaque" } : null })} />
                    Rodízio de cores: a cor de acento troca a cada bloco
                  </label>
                  {template.colorCycle && (
                    <>
                      <div className="ressoa-cap__swatches">
                        {template.colorCycle.colors.map((c, i) => (
                          <input key={i} type="color" aria-label={`Cor ${i + 1} do rodízio`} value={c.slice(0, 7)} onChange={(e) => {
                            const colors = template.colorCycle!.colors.map((x, j) => (j === i ? e.target.value : x));
                            set({ colorCycle: { ...template.colorCycle, colors } });
                          }} />
                        ))}
                      </div>
                      <label>Vale para
                        <select value={template.colorCycle.target} onChange={(e) => set({ colorCycle: { ...template.colorCycle, target: e.target.value } })}>
                          <option value="destaque">Destaques e palavra falada</option>
                          <option value="todas">Todas as palavras do bloco</option>
                        </select>
                      </label>
                    </>
                  )}
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Efeitos</legend>
                  <label>
                    <input type="checkbox" checked={!!template.vfx.glow} onChange={(e) => set({ vfx: { ...template.vfx, glow: e.target.checked ? "#FFFFFF" : null } })} />
                    Brilho em volta das letras
                    {template.vfx.glow && <input type="color" aria-label="Cor do brilho" value={template.vfx.glow.slice(0, 7)} onChange={(e) => set({ vfx: { ...template.vfx, glow: e.target.value } })} />}
                  </label>
                  <label>
                    <input type="checkbox" checked={!!template.vfx.underlineEmphasis} onChange={(e) => set({ vfx: { ...template.vfx, underlineEmphasis: e.target.checked ? template.fonts.emphasis.color.slice(0, 7) : null } })} />
                    Sublinhar as palavras de destaque
                    {template.vfx.underlineEmphasis && <input type="color" aria-label="Cor do sublinhado" value={template.vfx.underlineEmphasis.slice(0, 7)} onChange={(e) => set({ vfx: { ...template.vfx, underlineEmphasis: e.target.value } })} />}
                  </label>
                  <label>
                    <input type="checkbox" checked={template.vfx.stamp} onChange={(e) => set({ vfx: { ...template.vfx, stamp: e.target.checked } })} />
                    Carimbo: o destaque entra com impacto e tremor
                  </label>
                  <label>
                    <input type="checkbox" checked={!!template.vfx.breathe} onChange={(e) => set({ vfx: { ...template.vfx, breathe: e.target.checked } })} />
                    O destaque "respira" (pulsa de leve) na tela
                  </label>
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Acabamento</legend>
                  <label>Contorno <input type="number" min={0} max={30} value={template.stroke.width} onChange={(e) => set({ stroke: { ...template.stroke, width: Number(e.target.value) } })} />
                    {template.stroke.width > 0 && <input type="color" aria-label="Cor do contorno" value={template.stroke.color.slice(0, 7)} onChange={(e) => set({ stroke: { ...template.stroke, color: e.target.value } })} />}
                  </label>
                  <label>Sombra
                    <select value={shadowKind(template.shadow)} onChange={(e) => set({ shadow: SHADOWS[e.target.value as ShadowKind] })}>
                      <option value="nenhuma">Nenhuma</option>
                      <option value="suave">Suave (desfocada)</option>
                      <option value="dura">Dura (deslocada, sem desfoque)</option>
                    </select>
                    {template.shadow && <input type="color" aria-label="Cor da sombra" value={template.shadow.color.slice(0, 7)} onChange={(e) => set({ shadow: { ...template.shadow, color: e.target.value + (template.shadow!.color.slice(7, 9) || "") } })} />}
                  </label>
                  {template.shadow && (
                    <>
                      <label>Desfoque da sombra <input type="range" min={0} max={40} step={1} value={template.shadow.blur} onChange={(e) => set({ shadow: { ...template.shadow, blur: Number(e.target.value) } })} /></label>
                      <label>Deslocamento ↓ <input type="number" min={-40} max={40} value={template.shadow.offsetY} onChange={(e) => set({ shadow: { ...template.shadow, offsetY: Number(e.target.value) } })} /></label>
                      <label>Deslocamento → <input type="number" min={-40} max={40} value={template.shadow.offsetX ?? 0} onChange={(e) => set({ shadow: { ...template.shadow, offsetX: Number(e.target.value) } })} /></label>
                    </>
                  )}
                  <ColorToggle label="Caixa atrás das palavras (encostadas viram uma faixa)" value={template.box} fallback="#FFE500" onChange={(box) => set({ box })} />
                  {(template.box || template.highlight?.box) && (
                    <label>Cantos da caixa <input type="range" min={0} max={0.6} step={0.02} value={template.boxRadius ?? 0} onChange={(e) => set({ boxRadius: Number(e.target.value) })} /></label>
                  )}
                </fieldset>
              </div>

              <div className="ressoa-cap__save">
                <input aria-label="Nome do modelo" value={template.name} onChange={(e) => setTemplate((t) => ({ ...t, name: e.target.value.slice(0, 60) }))} />
                <button type="button" onClick={saveAs} disabled={busy}>Salvar como meu modelo</button>
              </div>
            </div>
            </div>
          )}

          {tab === "palavras" && (
            <>
              <p className="ressoa-yt__hint">
                Clique numa palavra para ligar ou desligar o <strong>destaque</strong>. Clique duas vezes para <strong>corrigir</strong> o texto.
                Vale para todos os cortes deste vídeo. Depois clique em “Aplicar”.
              </p>
              {!shown.length && <p className="ressoa-yt__hint">Este timeline não tem palavras do vídeo transcrito.</p>}
              <div className="ressoa-cap__words">
                {shown.map((w) => (editing === w.key ? (
                  <input
                    key={w.key}
                    autoFocus
                    aria-label="Corrigir palavra"
                    defaultValue={w.word}
                    className="ressoa-cap__word-edit"
                    onBlur={(e) => correct(w.key, e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") correct(w.key, (e.target as HTMLInputElement).value);
                      if (e.key === "Escape") setEditing(null);
                    }}
                  />
                ) : (
                  <button
                    key={w.key}
                    type="button"
                    className={`ressoa-cap__word${emphasis.has(w.key) ? " is-emphasis" : ""}${edits.corrections[w.key] ? " is-fixed" : ""}`}
                    title={`${w.start.toFixed(1)} s`}
                    onClick={() => toggleEmphasis(w.key)}
                    onDoubleClick={() => setEditing(w.key)}
                  >{w.word}</button>
                )))}
              </div>
            </>
          )}

          <div className="ressoa-panel__actions">
            {message && <p className="ressoa-yt__hint ressoa-panel__message" role="status">{message}</p>}
            <footer className="ressoa-yt__footer">
            <label className="ressoa-cap__scope">
              Aplicar em
              <select value={`${parts}:${scope}`} disabled={busy} onChange={(e) => {
                const [p, sc] = e.target.value.split(":");
                setParts(p as "tudo" | "trechos");
                setScope(sc as StyleScope);
              }}>
                <option value="tudo:cortes">Todos os cortes</option>
                <option value="tudo:atual">Só este timeline</option>
                <option value="trechos:cortes">Trechos de todos os cortes (a IA escolhe)</option>
                <option value="trechos:atual">Trechos deste timeline (a IA escolhe)</option>
              </select>
            </label>
            {parts === "trechos" && (
              <label className="ressoa-cap__scope" title="A IA escolhe as frases mais fortes. No resto, a legenda continua a do projeto.">
                Trechos por corte
                <select value={perCut} disabled={busy} onChange={(e) => setPerCut(Number(e.target.value))}>
                  {[1, 2, 3, 4].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
            )}
            <button type="button" onClick={onClose}>Fechar</button>
            <button type="button" className="primary" disabled={busy} onClick={() => void apply()}>{busy ? "Aplicando…" : "Aplicar"}</button>
          </footer>
          </div>
        </div>
    </RessoaSurface>
  );
}
