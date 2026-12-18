import { AudioLines, Mic, Music2, Play, Plus, Square, Type } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { BUNDLED_TRACKS } from "../edit/bundledMusic";
import { MOODS } from "../edit/music";
import { SOUND_BANK, type SoundId } from "../edit/sounds";
import { isSynthSound, synthesizeWav } from "../edit/soundSynth";
import { SERMON_TEXTS, type SermonInfo, type SermonTextKind } from "./sermonText";

// RESSOA: abas Texto e Áudio das Ferramentas, pensadas para corte de pregação. As bibliotecas
// genéricas do editor continuam na outra metade de cada aba ("Todos os modelos" / "Seus áudios").

const clean = (err: unknown) => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, "");

/** Alterna entre o painel do Ressoa e a biblioteca original do editor, ocupando a aba inteira. */
export function ToolSwitch({ labels, children }: { labels: [string, string]; children: [ReactNode, ReactNode] }) {
  const [side, setSide] = useState(0);
  return (
    <div className="ressoa-tool-switch">
      <div className="ressoa-tool-switch__tabs" role="tablist">
        {labels.map((label, i) => (
          <button key={label} type="button" role="tab" aria-selected={side === i} className={side === i ? "active" : ""} onClick={() => setSide(i)}>{label}</button>
        ))}
      </div>
      <div className="ressoa-tool-switch__body">{children[side]}</div>
    </div>
  );
}

// ---------- Texto ----------

const WHEN_LABEL = { inicio: "Início do corte", ponto: "No ponto atual", fim: "Fim do corte" } as const;
const FIELDS: [keyof SermonInfo, string, string][] = [
  ["speaker", "Quem fala", "Pr. João Silva"],
  ["church", "Igreja ou ministério", "Igreja Ressoa"],
  ["series", "Série ou tema", "Série Milagres"],
  ["handle", "@ do perfil", "@ressoa"],
  ["reference", "Referência", "João 2:7"],
];

type TextProps = {
  info: SermonInfo;
  onInfo: (info: SermonInfo) => void;
  /** Título do corte aberto (vira o gancho). */
  hook: string;
  onAdd: (kind: SermonTextKind) => string;
};

export function TextTools({ info, onInfo, hook, onAdd }: TextProps) {
  const [message, setMessage] = useState("");
  const set = (key: keyof SermonInfo, value: string) => onInfo({ ...info, [key]: value });
  const add = (kind: SermonTextKind) => {
    try { setMessage(onAdd(kind)); } catch (err) { setMessage(clean(err)); }
  };
  return (
    <div className="ressoa-tools-panel">
      <p className="ressoa-yt__hint"><Type size={14} aria-hidden="true" /> Textos prontos para corte de pregação. Cada um entra no lugar certo do corte e fica acima da legenda, com a fonte dela. Depois de adicionar, o texto pode ser editado no painel da direita.</p>
      <details className="ressoa-tools-panel__data" open={!info.speaker}>
        <summary>Dados do corte <small>(guardados neste projeto)</small></summary>
        <div className="ressoa-tools-panel__fields">
          {FIELDS.map(([key, label, placeholder]) => (
            <label key={key}>{label}
              <input value={info[key]} placeholder={placeholder} maxLength={key === "church" ? 80 : 60} onChange={(e) => set(key, e.target.value)} />
            </label>
          ))}
          <label className="ressoa-tools-panel__wide">Versículo
            <textarea rows={3} value={info.verse} maxLength={400} placeholder="Encham de água essas talhas." onChange={(e) => set("verse", e.target.value)} />
          </label>
        </div>
      </details>
      {message && <p className="ressoa-yt__hint" role="status">{message}</p>}
      <ul className="ressoa-tools-panel__list">
        {SERMON_TEXTS.map((t) => (
          <li key={t.id} className={`ressoa-tools-panel__item ressoa-tools-panel__item--${t.id}`}>
            <div>
              <strong>{t.name}</strong>
              <small>{WHEN_LABEL[t.when]}</small>
              <p>{t.id === "gancho" && hook ? `“${hook}”` : t.hint}</p>
            </div>
            <button type="button" aria-label={`Adicionar ${t.name}`} onClick={() => add(t.id)}><Plus size={14} /> Adicionar</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ---------- Áudio ----------

type AudioProps = {
  onMusic: (trackId: string) => Promise<string>;
  onSound: (soundId: SoundId) => Promise<string>;
  onOpenEdit: (tab: "trilha" | "sons" | "limpeza") => void;
};

function previewUrl(key: string): { url: string; temporary: boolean } {
  if (key.startsWith("music:")) {
    const track = BUNDLED_TRACKS.find((t) => `music:${t.id}` === key);
    return { url: `${import.meta.env.BASE_URL}ressoa-music/${track?.fileName ?? ""}`, temporary: false };
  }
  const id = key.slice("sound:".length);
  if (isSynthSound(id)) {
    const bytes = synthesizeWav(id);
    return { url: URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: "audio/wav" })), temporary: true };
  }
  return { url: `${import.meta.env.BASE_URL}builtin-assets/${id}.wav`, temporary: false };
}

export function AudioTools({ onMusic, onSound, onOpenEdit }: AudioProps) {
  const [playing, setPlaying] = useState("");
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const player = useRef<{ audio: HTMLAudioElement; release: () => void } | null>(null);

  const stop = () => {
    player.current?.audio.pause();
    player.current?.release();
    player.current = null;
    setPlaying("");
  };
  useEffect(() => () => { player.current?.audio.pause(); player.current?.release(); }, []);

  async function preview(key: string) {
    if (playing === key) { stop(); return; }
    stop();
    const { url, temporary } = previewUrl(key);
    const audio = new Audio(url);
    audio.volume = 0.7;
    const current = { audio, release: () => { if (temporary) URL.revokeObjectURL(url); } };
    player.current = current;
    audio.addEventListener("ended", () => { if (player.current === current) stop(); }, { once: true });
    setPlaying(key);
    try { await audio.play(); } catch { if (player.current === current) { stop(); setMessage("Não deu para tocar este áudio."); } }
  }

  async function run(key: string, job: () => Promise<string>) {
    if (busy) return;
    stop();
    setBusy(key);
    setMessage("");
    try { setMessage(await job()); } catch (err) { setMessage(clean(err)); } finally { setBusy(""); }
  }

  const playButton = (key: string, name: string) => (
    <button type="button" className="ressoa-tools-panel__play" aria-label={`${playing === key ? "Parar" : "Ouvir"} ${name}`} onClick={() => void preview(key)}>
      {playing === key ? <Square size={13} /> : <Play size={13} />}
    </button>
  );

  const transitions = SOUND_BANK.filter((s) => s.cinema);
  const details = SOUND_BANK.filter((s) => !s.cinema);
  const soundRow = (s: (typeof SOUND_BANK)[number]) => (
    <li key={s.id} className="ressoa-tools-panel__sound">
      {playButton(`sound:${s.id}`, s.name)}
      <span>{s.name}</span>
      <button type="button" aria-label={`Pôr ${s.name} no ponto atual`} disabled={!!busy} onClick={() => void run(`sound:${s.id}`, () => onSound(s.id))}><Plus size={13} /></button>
    </li>
  );

  return (
    <div className="ressoa-tools-panel">
      {message && <p className="ressoa-yt__hint" role="status">{message}</p>}

      <h3><Music2 size={14} aria-hidden="true" /> Trilha de fundo</h3>
      <p className="ressoa-yt__hint">Ouça e coloque no corte inteiro. A música abaixa sozinha quando a pessoa fala e sobe nas pausas.</p>
      <ul className="ressoa-tools-panel__list">
        {BUNDLED_TRACKS.map((t) => (
          <li key={t.id} className="ressoa-tools-panel__item">
            {playButton(`music:${t.id}`, t.title)}
            <div>
              <strong>{t.title.replace(/\s*\(.*\)$/, "")}</strong>
              <small>{t.moods.map((m) => MOODS.find((x) => x.id === m)?.name ?? m).join(", ")} · {Math.floor(t.duration / 60)}:{String(t.duration % 60).padStart(2, "0")}</small>
            </div>
            <button type="button" disabled={!!busy} onClick={() => void run(`music:${t.id}`, () => onMusic(t.id))}>{busy === `music:${t.id}` ? "Colocando…" : "Usar no corte"}</button>
          </li>
        ))}
      </ul>
      <button type="button" className="ressoa-tools-panel__link" onClick={() => onOpenEdit("trilha")}>Buscar mais músicas ou usar uma do computador (Edição › Trilha)</button>

      <h3><AudioLines size={14} aria-hidden="true" /> Efeitos sonoros</h3>
      <p className="ressoa-yt__hint">Ouça e clique em + para pôr no ponto atual. O volume já vem ajustado abaixo da voz.</p>
      <div className="ressoa-tools-panel__sounds">
        <div><small>Transições e impacto</small><ul>{transitions.map(soundRow)}</ul></div>
        <div><small>Destaques e detalhes</small><ul>{details.map(soundRow)}</ul></div>
      </div>
      <button type="button" className="ressoa-tools-panel__link" onClick={() => onOpenEdit("sons")}>Pôr sons sozinhos nas trocas e destaques do corte todo (Edição › Sons)</button>

      <h3><Mic size={14} aria-hidden="true" /> Voz</h3>
      <p className="ressoa-yt__hint">O volume da voz é igualado sozinho quando você aplica a edição. Para tirar pausas longas, “é…”, “né” e repetições, use a Limpeza.</p>
      <button type="button" className="ressoa-tools-panel__link" onClick={() => onOpenEdit("limpeza")}>Limpar a fala (Edição › Limpeza)</button>
    </div>
  );
}
