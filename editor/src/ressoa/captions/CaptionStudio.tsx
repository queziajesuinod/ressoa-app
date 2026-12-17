import { useMemo, useRef, useState } from "react";
import { X } from "lucide-react";
import type { CaptionEditsData, ReferenceFile } from "../types";
import { finalEmphasis, type CaptionWord } from "./engine";
import { CAPTION_FONTS } from "./textFont";
import { BUILT_IN_TEMPLATES, normalizeTemplate, type CaptionTemplate } from "./templates";
import type { StyleScope } from "./applyStyle";
import { CaptionPreview } from "./CaptionPreview";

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
  onApply: (template: CaptionTemplate, scope: StyleScope, edits: CaptionEditsData) => Promise<string>;
  onSaveTemplate: (template: CaptionTemplate) => CaptionTemplate[];
  onDeleteTemplate: (id: string) => CaptionTemplate[];
  onChooseReferences: () => Promise<ReferenceFile[]>;
  onStudy: (request: { references: string[]; notes: string; base?: CaptionTemplate; fonts: string[] }) => Promise<{ template: unknown; reading: Record<string, string>; images: number }>;
  onCancelStudy: () => void;
};

const READING_LABELS: [string, string][] = [
  ["letra", "Letra"], ["destaque", "Destaque"], ["tamanho_posicao", "Tamanho e posição"], ["cor", "Cor"], ["ritmo", "Ritmo"], ["entrada", "Entrada"],
];
const MAX_REFS = 6;

const FAMILIES = [...CAPTION_FONTS.map((f) => f.family), "Noto Sans SC"];
const ENTRANCES: [CaptionTemplate["animation"]["entrance"], string][] = [
  ["corte", "Corte seco"], ["desfoque", "Desfoque → nítido"], ["fade", "Aparecer"], ["pop", "Pop"], ["sobe", "Subir"],
];

export function CaptionStudio({
  videoName, words, initialTemplate, savedTemplates, initialEdits, onClose, onApply, onSaveTemplate, onDeleteTemplate,
  onChooseReferences, onStudy, onCancelStudy,
}: Props) {
  const [tab, setTab] = useState<Tab>("estilo");
  const [template, setTemplate] = useState<CaptionTemplate>(initialTemplate);
  const [saved, setSaved] = useState(savedTemplates);
  const [edits, setEdits] = useState<CaptionEditsData>(initialEdits);
  const [scope, setScope] = useState<StyleScope>("cortes");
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
      setMessage(await onApply(template, scope, edits));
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
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-label="Legendas" className="modal ressoa-yt ressoa-cap">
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
                    {FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <label>Peso <input type="number" min={100} max={900} step={100} value={template.fonts.base.weight} onChange={(e) => setFont("base", { weight: Number(e.target.value) })} /></label>
                  <label>Cor <input type="color" value={template.fonts.base.color.slice(0, 7)} onChange={(e) => setFont("base", { color: e.target.value })} /></label>
                </fieldset>
                <fieldset className="ressoa-cap__group">
                  <legend>Fonte de destaque</legend>
                  <select aria-label="Família da fonte de destaque" value={template.fonts.emphasis.family} onChange={(e) => setFont("emphasis", { family: e.target.value })}>
                    {FAMILIES.map((f) => <option key={f} value={f}>{f}</option>)}
                  </select>
                  <label>Peso <input type="number" min={100} max={900} step={100} value={template.fonts.emphasis.weight} onChange={(e) => setFont("emphasis", { weight: Number(e.target.value) })} /></label>
                  <label>Cor <input type="color" value={template.fonts.emphasis.color.slice(0, 7)} onChange={(e) => setFont("emphasis", { color: e.target.value })} /></label>
                  <label><input type="checkbox" checked={template.fonts.emphasis.italic} onChange={(e) => setFont("emphasis", { italic: e.target.checked })} /> Itálico</label>
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Tamanho</legend>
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
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Posição e blocos</legend>
                  <label>Layout
                    <select value={template.layout} onChange={(e) => set({ layout: e.target.value })}>
                      <option value="empilhado">Empilhado (uma palavra por linha)</option>
                      <option value="espalhado">Espalhado (duas colunas)</option>
                      <option value="linha">Em linha</option>
                    </select>
                  </label>
                  <label>Altura <input type="range" min={0.12} max={0.86} step={0.01} value={template.positionY} onChange={(e) => set({ positionY: Number(e.target.value) })} /> {Math.round(template.positionY * 100)}%</label>
                  <label>Palavras por bloco <input type="number" min={1} max={8} value={template.grouping.maxWords} onChange={(e) => set({ grouping: { ...template.grouping, maxWords: Number(e.target.value) } })} /></label>
                  <label><input type="checkbox" checked={template.grouping.emphasisAlone} onChange={(e) => set({ grouping: { ...template.grouping, emphasisAlone: e.target.checked } })} /> Destaque sozinho no bloco</label>
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Animação</legend>
                  <label>Entrada
                    <select value={template.animation.entrance} onChange={(e) => set({ animation: { ...template.animation, entrance: e.target.value, duration: template.animation.duration || 0.2 } })}>
                      {ENTRANCES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </label>
                  <label><input type="checkbox" checked={template.animation.reveal === "palavra"} onChange={(e) => set({ animation: { ...template.animation, reveal: e.target.checked ? "palavra" : "bloco" } })} /> Cada palavra aparece quando é falada</label>
                  <label><input type="checkbox" checked={template.animation.exit === "fade"} onChange={(e) => set({ animation: { ...template.animation, exit: e.target.checked ? "fade" : "corte" } })} /> Some suavemente</label>
                  <label><input type="checkbox" checked={template.animation.karaoke} onChange={(e) => set({ animation: { ...template.animation, karaoke: e.target.checked, reveal: e.target.checked ? "bloco" : template.animation.reveal } })} /> Karaokê (a palavra falada acende)</label>
                </fieldset>

                <fieldset className="ressoa-cap__group">
                  <legend>Acabamento</legend>
                  <label>Contorno <input type="number" min={0} max={30} value={template.stroke.width} onChange={(e) => set({ stroke: { ...template.stroke, width: Number(e.target.value) } })} /></label>
                  <label><input type="checkbox" checked={!!template.shadow} onChange={(e) => set({ shadow: e.target.checked ? { color: "#0000008C", blur: 14, offsetY: 4 } : null })} /> Sombra</label>
                  <label>Destaques por corte <input type="number" min={0} max={12} value={template.emphasisPerCut} onChange={(e) => set({ emphasisPerCut: Number(e.target.value) })} /></label>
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

          {message && <p className="ressoa-yt__hint" role="status">{message}</p>}

          <footer className="ressoa-yt__footer">
            <label className="ressoa-cap__scope">
              Aplicar em
              <select value={scope} disabled={busy} onChange={(e) => setScope(e.target.value as StyleScope)}>
                <option value="cortes">Todos os cortes</option>
                <option value="atual">Só este timeline</option>
              </select>
            </label>
            <button type="button" onClick={onClose}>Fechar</button>
            <button type="button" className="primary" disabled={busy} onClick={() => void apply()}>{busy ? "Aplicando…" : "Aplicar"}</button>
          </footer>
        </div>
      </section>
    </div>
  );
}
