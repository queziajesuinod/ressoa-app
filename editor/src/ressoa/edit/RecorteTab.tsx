import { ImagePlus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { loadEditModels } from "./editModels";
import { drawRecortePreview } from "./recortePreview";
import {
  BACKGROUND_SWATCHES, BOX_PRESETS, DEFAULT_RECORTE, MAX_CROP, MAX_RADIUS, normalizeRecorte, RECORTE_PRESETS,
  type BoxChoice, type RecorteSettings,
} from "./recorte";

// RESSOA: aba "Recorte" da Edição — o vídeo dentro de uma caixa arredondada sobre um fundo de cor ou de imagem
// (como na edição de referência). Corta a faixa do vídeo onde vinha o texto antigo; a caixa troca sozinha entre
// alta (plano fechado) e larga (plano aberto). Vale para o corte inteiro ou só para um trecho dele.

export type RecorteScope = "atual" | "cortes";
export interface RecorteRange { start: number; end: number }

type Props = {
  /** Onde guardar as escolhas (por projeto). */
  storageKey: string;
  /** Um quadro do corte aberto (JPEG base64): mostra a faixa que sai e a prévia da caixa. */
  sampleFrame: () => Promise<string | null>;
  /** Escolhe e importa a imagem do fundo. */
  pickImage: () => Promise<{ path: string; name: string; url: string } | null>;
  /** Tempo atual do player (para marcar o trecho). */
  playhead: () => number;
  /** Duração do corte aberto. */
  duration: number;
  onApply: (settings: RecorteSettings, scope: RecorteScope, range: RecorteRange | null, onProgress: (text: string) => void) => Promise<string>;
  onRemove: (scope: RecorteScope) => Promise<string>;
  /** Modelo vindo do Estudar edição (muda o nonce a cada uso). */
  load?: { settings: RecorteSettings; message: string; nonce: number } | null;
};

const SHAPES: [BoxChoice, string, string][] = [
  ["auto", "Automática", "Alta no plano fechado, larga quando a câmera abre no palco"],
  ["alta", BOX_PRESETS.alta.label, "Pessoa de perto, mais espaço para a legenda"],
  ["quadrada", BOX_PRESETS.quadrada.label, "Equilibrada"],
  ["larga", BOX_PRESETS.larga.label, "Mostra o quadro inteiro"],
  ["cartao", BOX_PRESETS.cartao.label, "Mais estreito, com fundo dos lados (bom para a pessoa saindo por cima)"],
];
const PREVIEW_W = 162;
const PREVIEW_H = 288;

function load(key: string): RecorteSettings {
  try {
    return normalizeRecorte(JSON.parse(localStorage.getItem(key) || "null") ?? DEFAULT_RECORTE);
  } catch {
    return DEFAULT_RECORTE;
  }
}
const pct = (v: number) => `${Math.round(v * 100)}%`;
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;

export function RecorteTab({ storageKey, sampleFrame, pickImage, playhead, duration, onApply, onRemove, load: loaded }: Props) {
  const [settings, setSettings] = useState<RecorteSettings>(() => load(storageKey));
  const [scope, setScope] = useState<RecorteScope>("cortes");
  const [part, setPart] = useState<"inteiro" | "trecho">("inteiro");
  const [range, setRange] = useState<RecorteRange>(() => ({ start: 0, end: Math.min(duration, 5) }));
  const [frame, setFrame] = useState<HTMLImageElement | null>(null);
  const [frameSrc, setFrameSrc] = useState("");
  const [bgImage, setBgImage] = useState<HTMLImageElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState("");
  const running = useRef(false);
  const canvas = useRef<HTMLCanvasElement>(null);
  const sample = useRef(sampleFrame);
  const [myModels] = useState(() => loadEditModels().filter((m) => m.recorte));

  const update = (patch: Partial<RecorteSettings>) => {
    const next = { ...settings, ...patch };
    setSettings(next);
    localStorage.setItem(storageKey, JSON.stringify(next));
  };

  useEffect(() => {
    let alive = true;
    sample.current().then((jpeg) => {
      if (!alive || !jpeg) return;
      const img = new Image();
      img.onload = () => { if (alive) setFrame(img); };
      img.src = `data:image/jpeg;base64,${jpeg}`;
      setFrameSrc(img.src);
    }).catch(() => {});
    return () => { alive = false; };
  }, []);

  // Prévia: fundo, sombra e caixa com o quadro do corte, com as mesmas contas do Aplicar.
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (ctx) drawRecortePreview(ctx, settings, frame, bgImage, PREVIEW_W);
  }, [settings, frame, bgImage]);

  useEffect(() => {
    if (!loaded) return;
    update(loaded.settings);
    setMessage(loaded.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded?.nonce]);

  async function chooseImage() {
    setMessage("");
    try {
      const picked = await pickImage();
      if (!picked) return;
      update({ background: { kind: "imagem", path: picked.path, name: picked.name, color: settings.background.color } });
      const img = new Image();
      img.onload = () => setBgImage(img);
      img.src = picked.url;
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  async function run(action: () => Promise<string>) {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    setProgress("");
    try {
      setMessage(await action());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
      setProgress("");
    }
  }

  const trecho = part === "trecho";
  const validRange = range.end - range.start >= 0.2;
  const applyScope: RecorteScope = trecho ? "atual" : scope;

  return (
    <div className="ressoa-cap__grid ressoa-recorte">
      <fieldset className="ressoa-cap__group ressoa-recorte__look">
        <legend>Prévia</legend>
        <canvas ref={canvas} width={PREVIEW_W} height={PREVIEW_H} className="ressoa-recorte__preview" aria-label="Prévia do recorte" />
        <p className="ressoa-yt__hint">Com a caixa automática, a prévia mostra a caixa alta; no plano aberto ela fica larga.</p>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Modelo</legend>
        <div className="ressoa-yt__types ressoa-recorte__presets" role="radiogroup" aria-label="Modelos de recorte">
          {RECORTE_PRESETS.map((p) => (
            <button key={p.id} type="button" title={p.description} disabled={busy} onClick={() => { update({ ...p.settings }); setMessage(`Modelo "${p.name}": ${p.description} Ajuste o que quiser e clique em Aplicar recorte.`); }}>{p.name}</button>
          ))}
        </div>
        {myModels.length > 0 && (
          <>
            <span className="ressoa-yt__hint">Meus modelos (do Estudar edição)</span>
            <div className="ressoa-yt__types ressoa-recorte__presets" role="radiogroup" aria-label="Meus modelos de recorte">
              {myModels.map((m) => (
                <button key={m.id} type="button" title={m.description} disabled={busy} onClick={() => { update({ ...m.recorte! }); setMessage(`Modelo "${m.name}" carregado. Ajuste o que quiser e clique em Aplicar recorte.`); }}>{m.name}</button>
              ))}
            </div>
          </>
        )}
        <p className="ressoa-yt__hint">Um modelo preenche as opções abaixo; cores, caixa e o resto continuam editáveis.</p>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Caixa</legend>
        <div className="ressoa-yt__types ressoa-recorte__shapes" role="radiogroup" aria-label="Formato da caixa">
          {[...SHAPES, ...(settings.customBox ? [["personalizada", "Do modelo", "A caixa medida no vídeo de referência"] as [BoxChoice, string, string]] : [])].map(([id, label, hint]) => (
            <button key={id} type="button" role="radio" aria-checked={settings.shape === id} title={hint}
              className={settings.shape === id ? "active" : ""} disabled={busy} onClick={() => update({ shape: id })}>{label}</button>
          ))}
        </div>
        <p className="ressoa-yt__hint">{settings.shape === "personalizada" ? "A caixa medida no vídeo de referência" : SHAPES.find(([id]) => id === settings.shape)?.[2]}.</p>
        <label>Cantos
          <input type="range" min={0} max={MAX_RADIUS} step={2} value={settings.radius} disabled={busy} onChange={(e) => update({ radius: Number(e.target.value) })} />
        </label>
        <label><input type="checkbox" checked={settings.shadow} disabled={busy} onChange={(e) => update({ shadow: e.target.checked })} /> Sombra suave embaixo da caixa</label>
        <label><input type="checkbox" checked={settings.follow} disabled={busy} onChange={(e) => update({ follow: e.target.checked })} /> Acompanhar quem fala (pelo rosto)</label>
        <label><input type="checkbox" checked={settings.breathe} disabled={busy} onChange={(e) => update({ breathe: e.target.checked })} /> Zoom lento e contínuo</label>
        <label><input type="checkbox" checked={settings.popOut} disabled={busy} onChange={(e) => update({ popOut: e.target.checked })} /> Pessoa saindo por cima da caixa (recorta quem fala; leva ~30 s por minuto de corte)</label>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Texto que já vem no vídeo</legend>
        <p className="ressoa-yt__hint">Corte a faixa onde o vídeo original já tem letreiro ou legenda: ela some e fica só a legenda nova.</p>
        {frameSrc && (
          <div className="ressoa-recorte__source">
            <img src={frameSrc} alt="Quadro do corte" />
            {settings.cropTop > 0 && <span className="ressoa-recorte__band" style={{ top: 0, height: pct(settings.cropTop) }}>sai</span>}
            {settings.cropBottom > 0 && <span className="ressoa-recorte__band" style={{ bottom: 0, height: pct(settings.cropBottom) }}>sai</span>}
          </div>
        )}
        <label>Cortar em cima ({pct(settings.cropTop)})
          <input type="range" min={0} max={MAX_CROP} step={0.01} value={settings.cropTop} disabled={busy} onChange={(e) => update({ cropTop: Number(e.target.value) })} />
        </label>
        <label>Cortar embaixo ({pct(settings.cropBottom)})
          <input type="range" min={0} max={MAX_CROP} step={0.01} value={settings.cropBottom} disabled={busy} onChange={(e) => update({ cropBottom: Number(e.target.value) })} />
        </label>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Fundo</legend>
        <div className="ressoa-recorte__swatches" role="radiogroup" aria-label="Cor do fundo">
          {BACKGROUND_SWATCHES.map((c) => (
            <button key={c} type="button" role="radio" aria-checked={settings.background.kind === "cor" && settings.background.color.toLowerCase() === c.toLowerCase()}
              aria-label={`Fundo ${c}`} className="ressoa-recorte__swatch" style={{ background: c }} disabled={busy}
              onClick={() => update({ background: { kind: "cor", color: c } })} />
          ))}
          <label className="ressoa-recorte__custom" title="Outra cor">
            <input type="color" aria-label="Outra cor de fundo" value={settings.background.color} disabled={busy}
              onChange={(e) => update({ background: settings.background.kind === "imagem" ? { ...settings.background, color: e.target.value } : { kind: "cor", color: e.target.value } })} />
          </label>
        </div>
        {settings.background.kind === "imagem" && (
          <p className="ressoa-yt__hint">Imagem: <strong>{settings.background.name}</strong>{" "}
            <button type="button" className="ressoa-pieces__link" disabled={busy} onClick={() => update({ background: { kind: "cor", color: settings.background.color } })}>usar só a cor</button></p>
        )}
        <button type="button" disabled={busy} onClick={() => void chooseImage()}><ImagePlus size={14} /> {settings.background.kind === "imagem" ? "Trocar imagem" : "Usar uma imagem de fundo"}</button>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Preto e branco</legend>
        <label><input type="checkbox" checked={settings.bwIntro} disabled={busy} onChange={(e) => update({ bwIntro: e.target.checked })} /> Na abertura (primeira frase)</label>
        <label><input type="checkbox" checked={settings.bwOutro} disabled={busy} onChange={(e) => update({ bwOutro: e.target.checked })} /> No fechamento (última frase)</label>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Onde</legend>
        {settings.span && !trecho && (
          <p className="ressoa-yt__hint">O modelo põe a caixa só de {pct(settings.span.start)} a {pct(settings.span.end)} de cada corte (como na referência); fora disso, tela cheia.{" "}
            <button type="button" className="ressoa-pieces__link" disabled={busy} onClick={() => update({ span: undefined })}>usar no corte inteiro</button></p>
        )}
        <div className="ressoa-yt__types" role="radiogroup" aria-label="Parte do corte">
          <button type="button" role="radio" aria-checked={!trecho} className={!trecho ? "active" : ""} disabled={busy} onClick={() => setPart("inteiro")}>O corte inteiro</button>
          <button type="button" role="radio" aria-checked={trecho} className={trecho ? "active" : ""} disabled={busy} onClick={() => setPart("trecho")}>Só um trecho</button>
        </div>
        {trecho ? (
          <>
            <div className="ressoa-recorte__range">
              <label>De (s)
                <input type="number" min={0} max={duration} step={0.1} value={Number(range.start.toFixed(1))} disabled={busy}
                  onChange={(e) => setRange({ ...range, start: Math.max(0, Number(e.target.value) || 0) })} />
              </label>
              <button type="button" disabled={busy} onClick={() => setRange({ ...range, start: Math.min(duration, playhead()) })}>Ponto atual</button>
              <label>Até (s)
                <input type="number" min={0} max={duration} step={0.1} value={Number(range.end.toFixed(1))} disabled={busy}
                  onChange={(e) => setRange({ ...range, end: Math.min(duration, Number(e.target.value) || 0) })} />
              </label>
              <button type="button" disabled={busy} onClick={() => setRange({ ...range, end: Math.min(duration, playhead()) })}>Ponto atual</button>
            </div>
            <p className="ressoa-yt__hint">{validRange ? `De ${clock(range.start)} até ${clock(range.end)} deste corte. Fora do trecho, o vídeo fica em tela cheia.` : "O fim do trecho precisa vir depois do início."}</p>
          </>
        ) : (
          <label>Em quais cortes
            <select value={scope} disabled={busy} onChange={(e) => setScope(e.target.value as RecorteScope)}>
              <option value="cortes">Todos os cortes</option>
              <option value="atual">Só este timeline</option>
            </select>
          </label>
        )}
        <div className="ressoa-ov__actions">
          <button type="button" className="primary" disabled={busy || (trecho && !validRange)}
            onClick={() => void run(() => onApply(settings, applyScope, trecho ? range : null, setProgress))}>{busy ? "Aplicando…" : "Aplicar recorte"}</button>
          <button type="button" disabled={busy} onClick={() => void run(() => onRemove(applyScope))}><Trash2 size={14} /> Voltar para tela cheia</button>
        </div>
        {busy && progress && <p className="ressoa-yt__hint" role="status">{progress}</p>}
        {message && <p className="ressoa-yt__hint" role="status">{message}</p>}
        <p className="ressoa-yt__hint">Aplique o recorte antes da Edição (zoom, transições): a Edição respeita a caixa. Ctrl+Z desfaz.</p>
      </fieldset>
    </div>
  );
}
