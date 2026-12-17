import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, FolderOpen, Play, Search, Square } from "lucide-react";
import type { MusicResult, MusicSearchResult } from "../../core/onlineMusic";
import { BUNDLED_TRACKS, bundledTrackFor, type BundledTrack } from "./bundledMusic";
import { MOODS, type MusicOptions } from "./music";
import { musicPickCredit, musicPickName, type MusicPick } from "./musicPick";

// RESSOA (Fase 6d): aba Trilha da Edição — o clima, a mixagem e a escolha da música
// (busca em bibliotecas livres ou arquivo do computador).

type Props = {
  music: MusicOptions;
  onMusic: (patch: Partial<MusicOptions>) => void;
  pick: MusicPick | null;
  onPick: (pick: MusicPick | null) => void;
};

const clock = (s: number) => (s > 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "");

export function MusicTab({ music, onMusic, pick, onPick }: Props) {
  const api = window.editorAPI;
  const mood = MOODS.find((m) => m.id === music.mood) ?? MOODS[0];
  const [query, setQuery] = useState(mood.query);
  const [result, setResult] = useState<MusicSearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [playing, setPlaying] = useState("");
  const [note, setNote] = useState("");
  const audio = useRef<HTMLAudioElement | null>(null);
  const request = useRef(0);

  const stop = () => {
    request.current += 1;
    audio.current?.pause();
    audio.current = null;
    setPlaying("");
  };
  useEffect(() => () => {
    request.current += 1;
    audio.current?.pause();
  }, []);

  async function search(value: string) {
    if (!api?.searchOnlineMusic || searching) return;
    setSearching(true);
    setNote("");
    try {
      setResult(await api.searchOnlineMusic(value.trim().slice(0, 120)));
    } catch {
      setNote("Não deu para buscar agora. Tente de novo em instantes.");
    } finally {
      setSearching(false);
    }
  }

  async function preview(track: MusicResult) {
    if (!api) return;
    if (playing === track.id) { stop(); return; }
    stop();
    const version = ++request.current;
    setPlaying(track.id);
    try {
      const url = await api.previewOnlineMusic(track.id);
      if (request.current !== version) return;
      const player = new Audio(url);
      audio.current = player;
      player.volume = 0.6;
      player.addEventListener("ended", () => { if (audio.current === player) stop(); }, { once: true });
      await player.play();
    } catch {
      if (request.current === version) {
        setPlaying("");
        setNote("Não deu para tocar essa música. Tente outra.");
      }
    }
  }

  async function previewBundled(track: BundledTrack) {
    const key = `bundled:${track.id}`;
    if (playing === key) { stop(); return; }
    stop();
    const version = ++request.current;
    setPlaying(key);
    try {
      const player = new Audio(`${import.meta.env.BASE_URL}ressoa-music/${track.fileName}`);
      audio.current = player;
      player.volume = 0.6 * track.gain;
      player.addEventListener("ended", () => { if (audio.current === player) stop(); }, { once: true });
      await player.play();
    } catch {
      if (request.current === version) {
        setPlaying("");
        setNote("Não deu para tocar essa faixa.");
      }
    }
  }

  async function fromComputer() {
    if (!api) return;
    stop();
    try {
      const [asset] = await api.importMedia();
      if (!asset) return;
      if (asset.kind !== "audio") { setNote("Escolha um arquivo de áudio (mp3, wav, m4a…)."); return; }
      onPick({ kind: "file", path: asset.path, name: asset.name });
      setNote("");
    } catch {
      setNote("Não deu para abrir esse arquivo.");
    }
  }

  const choose = (track: MusicResult) => {
    stop();
    const { id, title, creator, sourceUrl, license, licenseUrl } = track;
    onPick({ kind: "online", id, title, creator, sourceUrl, license, licenseUrl });
  };

  const fallback = bundledTrackFor(music.mood);
  const credit = pick ? musicPickCredit(pick) : null;
  const off = !music.enabled;

  return (
    <div className="ressoa-cap__grid">
      <fieldset className="ressoa-cap__group">
        <legend>Trilha de fundo</legend>
        <label>
          <input type="checkbox" checked={music.enabled} onChange={(e) => onMusic({ enabled: e.target.checked })} />
          Música de fundo em todos os cortes, abaixando sozinha quando alguém fala
        </label>
        <span>Clima</span>
        <div className="ressoa-yt__types" role="radiogroup" aria-label="Clima da música">
          {MOODS.map((m) => (
            <button key={m.id} type="button" role="radio" title={m.hint} aria-checked={music.mood === m.id}
              className={music.mood === m.id ? "active" : ""} disabled={off}
              onClick={() => { onMusic({ mood: m.id }); setQuery(m.query); }}>{m.name}</button>
          ))}
        </div>
        <p className="ressoa-yt__hint">{mood.hint}</p>
        <label>Volume nas pausas
          <input type="range" min={0} max={1} step={0.05} value={music.volume} disabled={off}
            onChange={(e) => onMusic({ volume: Number(e.target.value) })} />
          <output>{Math.round(music.volume * 100)}%</output>
        </label>
        <label>Abaixa durante a fala
          <input type="range" min={6} max={24} step={1} value={music.duckDb} disabled={off}
            onChange={(e) => onMusic({ duckDb: Number(e.target.value) })} />
          <output>−{music.duckDb} dB</output>
        </label>
        <label>Entrada suave (s)
          <input type="number" min={0} max={4} step={0.1} value={music.fadeIn} disabled={off}
            onChange={(e) => onMusic({ fadeIn: Number(e.target.value) })} />
        </label>
        <label>Saída suave (s)
          <input type="number" min={0} max={6} step={0.1} value={music.fadeOut} disabled={off}
            onChange={(e) => onMusic({ fadeOut: Number(e.target.value) })} />
        </label>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Música</legend>
        {pick ? (
          <div className="ressoa-mu__pick">
            <Check size={14} aria-hidden="true" />
            <div>
              <strong>{musicPickName(pick)}</strong>
              <small>{pick.kind === "online" ? `${pick.creator} · ${pick.license}` : pick.kind === "bundled" ? "Incluída no app · CC0 (domínio público)" : "Do computador — confirme que você pode usar"}</small>
            </div>
            <button type="button" onClick={() => onPick(null)}>Trocar</button>
          </div>
        ) : (
          <p className="ressoa-yt__hint">{fallback
            ? `Nenhuma música escolhida: vou usar "${fallback.title}", a faixa incluída para o clima ${mood.name}.`
            : `Nenhuma música escolhida, e o clima ${mood.name} não tem faixa incluída. Sem música, aplicar não mexe na trilha.`}</p>
        )}
        {credit && (
          <div className="ressoa-mu__credit">
            <small>{pick?.kind === "online" && pick.license === "CC BY" ? "Crédito obrigatório na descrição do post:" : "Crédito (opcional, é domínio público):"}</small>
            <code>{credit}</code>
            <button type="button" onClick={() => void navigator.clipboard.writeText(credit).then(() => setNote("Crédito copiado."), () => setNote("Não deu para copiar."))}>
              <Copy size={13} /> Copiar crédito
            </button>
          </div>
        )}
        <span>Incluídas no app (funcionam sem internet)</span>
        <ul className="ressoa-mu__results">
          {BUNDLED_TRACKS.map((t) => (
            <li key={t.id} className={pick?.kind === "bundled" && pick.id === t.id ? "active" : ""}>
              <button type="button" className="ressoa-ed__play" aria-label={playing === `bundled:${t.id}` ? "Parar" : `Ouvir ${t.title}`} onClick={() => void previewBundled(t)}>
                {playing === `bundled:${t.id}` ? <Square size={13} /> : <Play size={13} />}
              </button>
              <div>
                <strong title={t.title}>{t.title}</strong>
                <small>{[clock(t.duration), t.creator, t.license, t.moods.map((m) => MOODS.find((x) => x.id === m)?.name).join("/")].join(" · ")}</small>
              </div>
              <button type="button" className="primary" onClick={() => { stop(); onPick({ kind: "bundled", id: t.id }); }}>Usar</button>
            </li>
          ))}
        </ul>
        <span>Buscar em bibliotecas livres</span>
        <form className="ressoa-mu__search" onSubmit={(e) => { e.preventDefault(); void search(query); }}>
          <input aria-label="Buscar música livre" value={query} maxLength={120} placeholder="ex.: calm piano" onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" disabled={searching || !api?.searchOnlineMusic}><Search size={13} /> {searching ? "Buscando…" : "Buscar"}</button>
        </form>
        <button type="button" className="ressoa-mu__file" onClick={() => void fromComputer()}><FolderOpen size={13} /> Escolher do computador</button>
        <p className="ressoa-yt__hint">
          A busca envia só as palavras-chave a bibliotecas livres (Incompetech, Openverse). Músicas CC BY exigem o crédito no post.
        </p>
        {result && !result.tracks.length && <p className="ressoa-yt__hint">Nada encontrado. Tente palavras mais curtas, em inglês.</p>}
        {result?.openverse === "limited" && <p className="ressoa-yt__hint">Openverse limitou as buscas agora; mostrando outras fontes.</p>}
        <ul className="ressoa-mu__results">
          {result?.tracks.filter((t) => t.downloadable).map((t) => (
            <li key={t.id} className={pick?.kind === "online" && pick.id === t.id ? "active" : ""}>
              <button type="button" className="ressoa-ed__play" aria-label={playing === t.id ? "Parar" : `Ouvir ${t.title}`} onClick={() => void preview(t)}>
                {playing === t.id ? <Square size={13} /> : <Play size={13} />}
              </button>
              <div>
                <strong title={t.title}>{t.title}</strong>
                <small>{[clock(t.duration), t.creator, t.license, t.provider].filter(Boolean).join(" · ")}</small>
              </div>
              <button type="button" onClick={() => void api?.openOnlineMusicSource(t.id)} aria-label={`Ver a origem de ${t.title}`}><ExternalLink size={13} /></button>
              <button type="button" className="primary" onClick={() => choose(t)}>Usar</button>
            </li>
          ))}
        </ul>
        {note && <p className="ressoa-yt__hint" role="status">{note}</p>}
      </fieldset>
    </div>
  );
}
