import { useEffect, useRef, useState } from "react";
import { RessoaSurface } from "../workspace/RessoaSurface";
import { Play, Square, X } from "lucide-react";
import { BUILT_IN_EDITS, deleteCustomEdit, loadSavedEdits, normalizeEdit, type EditScope, type EditTemplate } from "./applyEdit";
import { LOOKS, type Density, type LookId, type ZoomStrength } from "./videoEffects";
import { MAX_CINEMA, SOUND_BANK, type SoundId, type SoundOptions, type SoundSlot } from "./sounds";
import { isSynthSound, synthesizeWav } from "./soundSynth";
import { MusicTab } from "./MusicTab";
import { OverlayLibrary } from "./OverlayLibrary";
import { CleanTab, type CleanAnalysis } from "./CleanTab";
import { PiecesTab, type PiecesSettings } from "./PiecesTab";
import { RecorteTab } from "./RecorteTab"; // RESSOA: vídeo numa caixa sobre fundo de cor/imagem
import { StudyEditTab } from "./StudyEditTab"; // RESSOA: modelo de edição a partir de vídeos de referência
import { StylesTab, type StyleScope } from "./StylesTab"; // RESSOA: estilo em um clique
import type { EditModel } from "./editModels";
import type { RecorteSettings } from "./recorte";
import type { CaptionTemplate } from "../captions/templates";
import type { CleanOptions } from "../cuts/cleanSpeech";
import type { AccentStyle } from "./transitions";

const ACCENT_CHOICES: [AccentStyle, string, string][] = [
  ["alternar", "Alternar", "Painel e flash de cor, um de cada vez"],
  ["painel", "Painel", "Uma faixa de cor atravessa a tela"],
  ["flash", "Flash", "A tela tinge de cor por um instante"],
  ["overlay", "Overlays", "Seus vídeos de transição (luz, filme, pincel)"],
  ["misto", "Misto", "Overlay, painel, overlay, flash…"],
];
const usesOverlays = (style: AccentStyle) => style === "overlay" || style === "misto";
import type { MusicPick } from "./musicPick";

// RESSOA (Fase 6): tela "Edição" — o que vai além da legenda, aplicado em todos os cortes de uma vez.
// Abas: Vídeo (cor, zoom, momento P&B), Transições (painel/flash de cor), Sons (efeitos), Trilha (música de fundo).

type Tab = "estilos" | "limpeza" | "estudar" | "recorte" | "animacoes" | "video" | "transicoes" | "sons" | "trilha";

type Props = {
  videoName: string;
  initialEdit: EditTemplate;
  /** Música escolhida para a trilha deste projeto. */
  initialMusicPick: MusicPick | null;
  onMusicPick: (pick: MusicPick | null) => void;
  onClose: () => void;
  onApply: (edit: EditTemplate, scope: EditScope, musicPick: MusicPick | null) => Promise<string>;
  /** Desenha como painel fixo (etapa do trilho) em vez de janela. */
  embedded?: boolean;
  /** Fase 8: limpeza da fala (aba Limpeza). Sem isso, a aba não aparece. */
  analyzeClean?: (options: CleanOptions, excluded: Set<string>) => CleanAnalysis | null;
  onClean?: (options: CleanOptions, excluded: string[], scope: "atual" | "cortes") => Promise<string>;
  /** Fase 8: animações da biblioteca da pessoa (aba Animações). Sem isso, a aba não aparece. */
  pieces?: { storageKey: string; onGenerate: (settings: PiecesSettings, ids: string[]) => Promise<string>; onClear: () => string };
  /** Recorte: vídeo numa caixa arredondada sobre fundo de cor/imagem (aba Recorte). Sem isso, a aba não aparece. */
  recorte?: Parameters<typeof RecorteTab>[0];
  /** Estudar edição: aplica a legenda de um modelo (o recorte vai para a aba Recorte). */
  study?: { onApplyCaption: (template: CaptionTemplate) => Promise<string> };
  /** Estilo em um clique (legenda + recorte + edição). Sem isso, a aba Estilos não aparece. */
  /** Aba que abre primeiro (atalhos das Ferramentas). */
  initialTab?: "limpeza" | "trilha" | "sons";
  styles?: { onApply: (style: EditModel, scope: StyleScope, onProgress: (text: string) => void) => Promise<string>; snapshot: (name: string) => EditModel };
};

const DENSITIES: [Density, string, string][] = [
  ["calma", "Calma", "muda no máximo a cada ~6 s"],
  ["media", "Média", "a cada ~3,5 s"],
  ["intensa", "Intensa", "a cada ~2 s"],
];
const STRENGTHS: [ZoomStrength, string][] = [["suave", "Suave"], ["media", "Média"], ["forte", "Forte"]];
// Amostra de cor de cada look (só para a tela).
const SWATCH: Record<LookId, string> = {
  neutro: "linear-gradient(135deg,#6b6f7a,#c9ccd3)",
  "cinema-quente": "linear-gradient(135deg,#3a2418,#d29a62)",
  contraste: "linear-gradient(135deg,#111,#f2e6d8)",
  frio: "linear-gradient(135deg,#1b2a3a,#9ec3e6)",
  pb: "linear-gradient(135deg,#111,#e6e6e6)",
};

const SOUND_SLOTS: [keyof Pick<SoundOptions, "transition" | "emphasis" | "pb">, string, string][] = [
  ["transition", "Nas transições", "Toca na troca de enquadramento ou no painel/flash de cor (sem transição, nas 2 trocas mais espaçadas)."],
  ["emphasis", "Nas palavras de destaque", "Um toque curto quando aparece uma palavra destacada da legenda."],
  ["pb", "Na entrada do momento P&B", "Marca a pergunta forte que fica em preto e branco."],
];

/** Endereço para ouvir o som na tela (os do Ressoa são gerados na hora). */
function soundPreviewUrl(id: SoundId): { url: string; temporary: boolean } {
  if (isSynthSound(id)) {
    const bytes = synthesizeWav(id);
    return { url: URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" })), temporary: true };
  }
  return { url: `${import.meta.env.BASE_URL}builtin-assets/${id}.wav`, temporary: false };
}

export function EditStudio({ videoName, initialEdit, initialMusicPick, onMusicPick, onClose, onApply, embedded, analyzeClean, onClean, pieces, recorte, study, styles, initialTab }: Props) {
  const [tab, setTab] = useState<Tab>(initialTab ?? "video");
  const [styleFocus, setStyleFocus] = useState<{ id: string; nonce: number } | null>(null);
  const [recorteLoad, setRecorteLoad] = useState<{ settings: RecorteSettings; message: string; nonce: number } | null>(null);

  // Usar um modelo do Estudar edição: aplica a legenda e leva o recorte para a aba Recorte (para conferir e aplicar).
  async function useModel(model: EditModel): Promise<string> {
    const caption = model.legenda && study ? await study.onApplyCaption(model.legenda) : "";
    if (!model.recorte) return `${caption} O modelo "${model.name}" é em tela cheia (sem caixa).`.trim();
    setRecorteLoad({ settings: model.recorte, message: `Modelo "${model.name}" carregado. ${caption} Confira a prévia e clique em Aplicar recorte.`.replace(/\s+/g, " "), nonce: Date.now() });
    setTab("recorte");
    return "";
  }
  const [edit, setEdit] = useState<EditTemplate>(initialEdit);
  // Módulos de edição gravados (ex.: do Estudar edição); relidos ao voltar para as abas da edição.
  const [savedEdits, setSavedEdits] = useState<EditTemplate[]>(() => loadSavedEdits());
  useEffect(() => { if (tab !== "estudar") setSavedEdits(loadSavedEdits()); }, [tab]);
  const [scope, setScope] = useState<EditScope>("cortes");
  const [musicPick, setMusicPick] = useState<MusicPick | null>(initialMusicPick);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const running = useRef(false);
  const [playing, setPlaying] = useState<SoundId | null>(null);
  const player = useRef<{ audio: HTMLAudioElement; release: () => void } | null>(null);

  const stopSound = () => {
    player.current?.audio.pause();
    player.current?.release();
    player.current = null;
    setPlaying(null);
  };
  useEffect(() => stopSound, []);

  async function previewSound(id: SoundId) {
    const again = playing === id;
    stopSound();
    if (again) return;
    const { url, temporary } = soundPreviewUrl(id);
    const audio = new Audio(url);
    audio.volume = Math.min(1, Math.max(0.05, edit.sounds.volume));
    const current = { audio, release: () => { if (temporary) URL.revokeObjectURL(url); } };
    player.current = current;
    audio.onended = () => { if (player.current === current) stopSound(); };
    try {
      await audio.play();
      if (player.current === current) setPlaying(id);
    } catch {
      if (player.current === current) stopSound();
      setMessage("Não deu para tocar o som aqui. Ele ainda funciona no vídeo.");
    }
  }

  const setVideo = (patch: Partial<EditTemplate["video"]>) =>
    setEdit((e) => normalizeEdit({ ...e, video: { ...e.video, ...patch } }, e));
  const setZoom = (patch: Partial<EditTemplate["video"]["zoom"]>) => setVideo({ zoom: { ...edit.video.zoom, ...patch } });
  const setTransitions = (patch: Partial<EditTemplate["transitions"]>) =>
    setEdit((e) => normalizeEdit({ ...e, transitions: { ...e.transitions, ...patch } }, e));
  const setSounds = (patch: Partial<SoundOptions>) =>
    setEdit((e) => normalizeEdit({ ...e, sounds: { ...e.sounds, ...patch } }, e));
  const setMusic = (patch: Partial<EditTemplate["music"]>) =>
    setEdit((e) => normalizeEdit({ ...e, music: { ...e.music, ...patch } }, e));
  const pickMusic = (pick: MusicPick | null) => {
    setMusicPick(pick);
    onMusicPick(pick);
  };

  async function apply() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    try {
      setMessage(await onApply(edit, scope, musicPick));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <RessoaSurface embedded={embedded} label="Edição" className="ressoa-yt ressoa-cap" busy={busy} onClose={onClose}>
        <header>
          <h2>Edição — {videoName}</h2>
          <button aria-label="Fechar" onClick={onClose}><X size={18} /></button>
        </header>
        <nav className="ressoa-cap__tabs" role="tablist">
          {([...(analyzeClean && onClean ? [["limpeza", "Limpeza"]] as const : []), ...(recorte && study ? [["estudar", "Estudar edição"]] as const : []), ...(recorte ? [["recorte", "Recorte"]] as const : []), ...(pieces ? [["animacoes", "Animações"]] as const : []), ["video", "Vídeo"], ["transicoes", "Transições"], ["sons", "Sons"], ["trilha", "Trilha"], ...(styles && recorte ? [["estilos", "Tudo de uma vez"]] as const : [])] as const).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? "active" : ""}
              onClick={() => setTab(id)}
            >{label}</button>
          ))}
        </nav>

        <div className="modal-body ressoa-yt__body ressoa-cap__body">
          {tab === "limpeza" && analyzeClean && onClean && <CleanTab analyze={analyzeClean} onClean={onClean} />}
          {tab === "estilos" && styles && recorte && <StylesTab onApply={styles.onApply} snapshot={styles.snapshot} sampleFrame={recorte.sampleFrame} onStudy={() => setTab("estudar")} focus={styleFocus} />}
          {tab === "estudar" && recorte && study && <StudyEditTab onUse={useModel} sampleFrame={recorte.sampleFrame} onUseAll={styles ? (model) => { setStyleFocus({ id: model.id, nonce: Date.now() }); setTab("estilos"); } : undefined} />}
          {tab === "recorte" && recorte && <RecorteTab {...recorte} load={recorteLoad} />}
          {tab === "animacoes" && pieces && <PiecesTab storageKey={pieces.storageKey} onGenerate={pieces.onGenerate} onClear={pieces.onClear} />}
          {tab !== "estilos" && tab !== "limpeza" && tab !== "estudar" && tab !== "recorte" && tab !== "animacoes" && <>
          <label className="ressoa-yt__field">
            <span>Modelo de edição</span>
            <select value={edit.id} disabled={busy} onChange={(e) => {
              const next = [...BUILT_IN_EDITS, ...savedEdits].find((t) => t.id === e.target.value);
              if (next) setEdit(next);
            }}>
              {![...BUILT_IN_EDITS, ...savedEdits].some((t) => t.id === edit.id) && <option value={edit.id}>{edit.name} (em uso)</option>}
              <optgroup label="Prontos">
                {BUILT_IN_EDITS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </optgroup>
              {savedEdits.length > 0 && (
                <optgroup label="Minhas edições">
                  {savedEdits.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </optgroup>
              )}
            </select>
          </label>
          <p className="ressoa-yt__hint">{edit.description}</p>
          {savedEdits.some((t) => t.id === edit.id) && (
            <button type="button" className="ressoa-edit__forget" disabled={busy} onClick={() => setSavedEdits(deleteCustomEdit(edit.id))}>Apagar de Minhas edições</button>
          )}

          {tab === "video" && (
            <div className="ressoa-cap__grid">
              <fieldset className="ressoa-cap__group">
                <legend>Cor</legend>
                <div className="ressoa-ed__looks" role="radiogroup" aria-label="Cor do vídeo">
                  {(Object.keys(LOOKS) as LookId[]).map((id) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={edit.video.look === id}
                      className={`ressoa-ed__look${edit.video.look === id ? " active" : ""}`}
                      onClick={() => setVideo({ look: id })}
                    >
                      <span className="ressoa-ed__swatch" style={{ background: SWATCH[id] }} aria-hidden="true" />
                      {LOOKS[id].name}
                    </button>
                  ))}
                </div>
                <label>
                  <input type="checkbox" checked={edit.video.momentoPB} onChange={(e) => setVideo({ momentoPB: e.target.checked })} />
                  Momento P&amp;B: uma pergunta forte de cada corte em preto e branco, com a legenda em destaque
                </label>
                <label>
                  <input type="checkbox" checked={edit.video.hideJoins !== false} onChange={(e) => setVideo({ hideJoins: e.target.checked })} />
                  Esconder as emendas: na troca de trecho, o enquadramento muda e assenta devagar (e o som não estala)
                </label>
                <label>
                  <input type="checkbox" checked={edit.video.follow !== false} onChange={(e) => setVideo({ follow: e.target.checked })} />
                  Sempre enquadrar quem fala: o quadro acompanha a pessoa principal quando ela anda (nunca sai da tela)
                </label>
              </fieldset>

              <fieldset className="ressoa-cap__group">
                <legend>Zoom nas frases</legend>
                <label>
                  <input type="checkbox" checked={edit.video.zoom.enabled} onChange={(e) => setZoom({ enabled: e.target.checked })} />
                  Trocar o enquadramento (perto/longe) no começo das frases
                </label>
                <span>Densidade</span>
                <div className="ressoa-yt__types" role="radiogroup" aria-label="Densidade">
                  {DENSITIES.map(([v, label, hint]) => (
                    <button key={v} type="button" role="radio" title={hint} aria-checked={edit.video.zoom.density === v}
                      className={edit.video.zoom.density === v ? "active" : ""} disabled={!edit.video.zoom.enabled}
                      onClick={() => setZoom({ density: v })}>{label}</button>
                  ))}
                </div>
                <span>Força</span>
                <div className="ressoa-yt__types" role="radiogroup" aria-label="Força do zoom">
                  {STRENGTHS.map(([v, label]) => (
                    <button key={v} type="button" role="radio" aria-checked={edit.video.zoom.strength === v}
                      className={edit.video.zoom.strength === v ? "active" : ""} disabled={!edit.video.zoom.enabled}
                      onClick={() => setZoom({ strength: v })}>{label}</button>
                  ))}
                </div>
                <label>
                  <input type="checkbox" checked={edit.video.zoom.punchOnEmphasis} disabled={!edit.video.zoom.enabled}
                    onChange={(e) => setZoom({ punchOnEmphasis: e.target.checked })} />
                  Batida rápida nas palavras de destaque
                </label>
              </fieldset>
            </div>
          )}

          {tab === "transicoes" && (
            <div className="ressoa-cap__grid">
              <fieldset className="ressoa-cap__group">
                <legend>Acentos de transição</legend>
                <label>
                  <input type="checkbox" checked={edit.transitions.enabled} onChange={(e) => setTransitions({ enabled: e.target.checked })} />
                  Acento nas trocas de enquadramento e na entrada do momento P&amp;B
                </label>
                <span>Tipo</span>
                <div className="ressoa-yt__types ressoa-ed__styles" role="radiogroup" aria-label="Tipo de acento">
                  {ACCENT_CHOICES.map(([v, label, hint]) => (
                    <button key={v} type="button" role="radio" title={hint} aria-checked={edit.transitions.style === v}
                      className={edit.transitions.style === v ? "active" : ""} disabled={!edit.transitions.enabled}
                      onClick={() => setTransitions({ style: v, ...(usesOverlays(v) && edit.transitions.onJoins === undefined ? { onJoins: true } : {}) })}>{label}</button>
                  ))}
                </div>
                <label>
                  <input type="checkbox" checked={!!edit.transitions.onJoins} disabled={!edit.transitions.enabled}
                    onChange={(e) => setTransitions({ onJoins: e.target.checked })} />
                  Cobrir primeiro as emendas do corte montado (onde um trecho encosta no outro)
                </label>
                <label>
                  <input type="checkbox" checked={!!edit.transitions.silhouette} disabled={!edit.transitions.enabled}
                    onChange={(e) => setTransitions({ silhouette: e.target.checked })} />
                  Silhueta branca da pessoa na primeira troca de cada corte (a pessoa é recortada no computador)
                </label>
                {edit.transitions.style !== "overlay" && (
                  <label>Cor do painel/flash
                    <input type="color" value={edit.transitions.color} disabled={!edit.transitions.enabled}
                      onChange={(e) => setTransitions({ color: e.target.value })} />
                  </label>
                )}
                <label>No máximo por corte
                  <input type="number" min={0} max={6} value={edit.transitions.maxPerCut} disabled={!edit.transitions.enabled}
                    onChange={(e) => setTransitions({ maxPerCut: Number(e.target.value) })} />
                </label>
                <p className="ressoa-yt__hint">
                  O <strong>painel</strong> atravessa a tela e cobre o quadro na troca (esconde o pulo); o <strong>flash</strong> tinge o
                  quadro por um instante; o <strong>overlay</strong> é um vídeo seu (luz, filme, pincel) cujo ponto de maior cobertura
                  cai exatamente na troca. Ficam a pelo menos 6 s um do outro e longe do começo e do fim.
                </p>
              </fieldset>
              <fieldset className="ressoa-cap__group ressoa-ed__library">
                <legend>Seus overlays</legend>
                <OverlayLibrary
                  selected={edit.transitions.overlays ?? []}
                  disabled={busy}
                  onSelected={(overlays) => setTransitions({ overlays })}
                />
                {!usesOverlays(edit.transitions.style) && (
                  <p className="ressoa-yt__hint">Para usar estes vídeos, escolha o tipo <strong>Overlays</strong> ou <strong>Misto</strong>.</p>
                )}
                <p className="ressoa-yt__hint">Use só vídeos que você tem direito de usar. Eles não são enviados para lugar nenhum.</p>
              </fieldset>
            </div>
          )}

          {tab === "sons" && (
            <div className="ressoa-cap__grid">
              <fieldset className="ressoa-cap__group">
                <legend>Sons de efeito</legend>
                <label>
                  <input type="checkbox" checked={edit.sounds.enabled} onChange={(e) => setSounds({ enabled: e.target.checked })} />
                  Colocar sons nos cortes, presos ao que a edição marcou
                </label>
                {SOUND_SLOTS.map(([slot, label, hint]) => {
                  const value = edit.sounds[slot];
                  return (
                    <div key={slot} className="ressoa-ed__sound">
                      <label title={hint}>
                        <span>{label}</span>
                        <select value={value} disabled={!edit.sounds.enabled}
                          onChange={(e) => setSounds({ [slot]: e.target.value as SoundSlot })}>
                          <option value="nenhum">Nenhum</option>
                          {SOUND_BANK.map((d) => <option key={d.id} value={d.id}>{d.name}{d.cinema ? " · cinema" : ""}</option>)}
                        </select>
                      </label>
                      <button type="button" className="ressoa-ed__play" disabled={value === "nenhum"}
                        aria-label={value !== "nenhum" && playing === value ? "Parar" : `Ouvir ${label.toLowerCase()}`}
                        onClick={() => value !== "nenhum" && void previewSound(value)}>
                        {value !== "nenhum" && playing === value ? <Square size={13} /> : <Play size={13} />}
                      </button>
                    </div>
                  );
                })}
                <label>Destaques com som por corte
                  <input type="number" min={0} max={6} value={edit.sounds.maxEmphasis}
                    disabled={!edit.sounds.enabled || edit.sounds.emphasis === "nenhum"}
                    onChange={(e) => setSounds({ maxEmphasis: Number(e.target.value) })} />
                </label>
                <label>Volume dos efeitos
                  <input type="range" min={0} max={1} step={0.05} value={edit.sounds.volume} disabled={!edit.sounds.enabled}
                    onChange={(e) => setSounds({ volume: Number(e.target.value) })} />
                  <output>{Math.round(edit.sounds.volume * 100)}%</output>
                </label>
              </fieldset>
              <fieldset className="ressoa-cap__group">
                <legend>Como funciona</legend>
                <p className="ressoa-yt__hint">
                  Cada som entra numa faixa própria, <strong>Efeitos sonoros</strong>, e o ponto forte dele cai exatamente
                  no instante marcado (o whoosh já vem subindo antes da troca). Sons de <strong>cinema</strong> (graves,
                  whoosh, subidas) são no máximo {MAX_CINEMA} por corte; destaques ficam a pelo menos 2,5 s um do outro;
                  nada fica encavalado nem colado no começo ou no fim. Aplicar de novo troca os sons, sem acumular.
                </p>
                <p className="ressoa-yt__hint">
                  Os sons são nossos: sintetizados pelo Ressoa ou do banco livre (MIT) do editor. Nenhum arquivo de terceiros.
                </p>
              </fieldset>
            </div>
          )}

          {tab === "trilha" && <MusicTab music={edit.music} onMusic={setMusic} pick={musicPick} onPick={pickMusic} />}

          <p className="ressoa-yt__hint">
            Aplique depois da legenda: o momento P&amp;B pinta a legenda daquele trecho. O vídeo completo de 2 h não recebe efeitos.
          </p>
          <div className="ressoa-panel__actions">
            {message && <p className="ressoa-yt__hint ressoa-panel__message" role="status">{message}</p>}
            <footer className="ressoa-yt__footer">
            <label className="ressoa-cap__scope">
              Aplicar em
              <select value={scope} disabled={busy} onChange={(e) => setScope(e.target.value as EditScope)}>
                <option value="cortes">Todos os cortes</option>
                <option value="atual">Só este timeline</option>
              </select>
            </label>
            <button type="button" onClick={onClose}>Fechar</button>
            <button type="button" className="primary" disabled={busy} onClick={() => void apply()}>{busy ? "Aplicando…" : "Aplicar"}</button>
          </footer>
          </div>
          </>}
        </div>
    </RessoaSurface>
  );
}
