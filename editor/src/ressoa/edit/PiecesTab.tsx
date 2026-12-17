import { FolderOpen, Sparkles } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddFonts, FontOptions } from "../captions/FontPicker";
import type { PieceThemeChoice, PiecesStatus } from "../types";

// RESSOA (Fase 8): aba "Animações" da Edição — a biblioteca de animações da pessoa (a pasta da
// fabrica dela). Ela escreve o roteiro/contexto, escolhe os tipos de animação, o ritmo e o visual
// (estilo, cores, fundo das telas cheias, fontes); a IA escolhe os momentos e escreve os textos;
// o app renderiza cada peça no visual escolhido e coloca na faixa "Animações".

export interface PiecesSettings {
  brief: string;
  /** Tipos escolhidos (null = todos). */
  tipos: string[] | null;
  density: "calma" | "media" | "intensa";
  max: number;
  theme: PieceThemeChoice;
}

const DEFAULTS: PiecesSettings = {
  brief: "", tipos: null, density: "media", max: 3,
  theme: { estilo: null, colors: {}, textura: true, fonts: {} },
};
const DENSITIES: [PiecesSettings["density"], string][] = [["calma", "Calma"], ["media", "Média"], ["intensa", "Intensa"]];
const COLORS: [keyof PieceThemeChoice["colors"], string, string][] = [
  ["fundo", "Fundo (telas cheias)", "#0B0D12"],
  ["texto", "Texto", "#FFFFFF"],
  ["bloco", "Bloco de destaque", "#0640FB"],
  ["marcador", "Marcador", "#F2C744"],
];

function load(key: string): PiecesSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "null") as Partial<PiecesSettings> | null;
    return raw ? { ...DEFAULTS, ...raw, theme: { ...DEFAULTS.theme, ...(raw.theme ?? {}) } } : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

type Props = {
  /** Onde guardar as escolhas (por projeto). */
  storageKey: string;
  onGenerate: (settings: PiecesSettings, ids: string[]) => Promise<string>;
  onClear: () => string;
};

export function PiecesTab({ storageKey, onGenerate, onClear }: Props) {
  const api = window.ressoaAPI;
  const [status, setStatus] = useState<PiecesStatus | null>(null);
  const [settings, setSettings] = useState<PiecesSettings>(() => load(storageKey));
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [message, setMessage] = useState("");
  const running = useRef(false);

  useEffect(() => {
    if (!api) return;
    let alive = true;
    api.piecesStatus().then((s) => { if (alive) setStatus(s); }, (err) => { if (alive) setMessage(String(err?.message ?? err)); });
    const off = api.onPiecesProgress((e) => setProgress(`Desenhando “${e.name}”: ${Math.round((e.done / Math.max(1, e.total)) * 100)}%`));
    return () => { alive = false; off(); };
  }, [api]);
  useEffect(() => { localStorage.setItem(storageKey, JSON.stringify(settings)); }, [storageKey, settings]);

  const tipos = useMemo(() => {
    const count = new Map<string, number>();
    for (const p of status?.pieces ?? []) count.set(p.tipo, (count.get(p.tipo) ?? 0) + 1);
    return [...count.entries()].sort((a, b) => a[0].localeCompare(b[0], "pt-BR"));
  }, [status]);

  if (!api) return <p className="ressoa-yt__hint">A biblioteca de animações precisa do app instalado.</p>;
  const set = (patch: Partial<PiecesSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const setTheme = (patch: Partial<PieceThemeChoice>) => setSettings((s) => ({ ...s, theme: { ...s.theme, ...patch } }));
  const chosen = settings.tipos ?? tipos.map(([t]) => t);
  const ids = (status?.pieces ?? []).filter((p) => chosen.includes(p.tipo)).map((p) => p.id);

  async function connect() {
    setMessage("");
    try {
      setStatus(await api!.connectPieces());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    }
  }

  async function generate() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setMessage("");
    setProgress("A IA está lendo a fala e o roteiro…");
    try {
      setMessage(await onGenerate(settings, ids));
    } catch (err) {
      setMessage(err instanceof Error ? err.message : String(err));
    } finally {
      running.current = false;
      setBusy(false);
      setProgress("");
    }
  }

  if (!status) return <p className="ressoa-yt__hint">Abrindo a biblioteca…</p>;
  if (!status.root || !status.pieces.length) {
    return (
      <fieldset className="ressoa-cap__group">
        <legend>Biblioteca de animações</legend>
        <p className="ressoa-yt__hint">
          Ligue a pasta da sua biblioteca de animações (a pasta da fabrica, onde ficam <code>tools/v2/catalogo.json</code> e as peças).
          O Ressoa lê as peças de lá e desenha cada uma com o texto da sua fala, nas suas cores e fontes. A pasta não é alterada
          nem copiada para o app.
        </p>
        {status.error && <p className="ressoa-yt__error" role="alert">{status.error}</p>}
        <button type="button" className="primary" onClick={() => void connect()}><FolderOpen size={14} /> Ligar a pasta da biblioteca</button>
        {message && <p className="ressoa-yt__error" role="alert">{message}</p>}
      </fieldset>
    );
  }

  return (
    <div className="ressoa-cap__grid ressoa-pieces">
      <fieldset className="ressoa-cap__group ressoa-pieces__brief">
        <legend>Roteiro para a IA</legend>
        <textarea
          rows={6}
          maxLength={4000}
          value={settings.brief}
          disabled={busy}
          placeholder={"Contexto e como editar. Ex.: É uma reflexão sobre ansiedade para jovens. Abra com a frase \"você não está sozinho\" em tela cheia; quando eu citar os 3 passos, mostre a lista; no fim, peça para comentarem \"amém\". Nada de animação durante a oração."}
          onChange={(e) => set({ brief: e.target.value })}
        />
        <p className="ressoa-yt__hint">A IA segue o roteiro primeiro; sem roteiro, escolhe os momentos mais fortes da fala. Os textos saem da sua fala.</p>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>O que pode entrar</legend>
        {tipos.map(([tipo, n]) => (
          <label key={tipo}>
            <input type="checkbox" checked={chosen.includes(tipo)} disabled={busy}
              onChange={(e) => set({ tipos: e.target.checked ? [...chosen, tipo] : chosen.filter((t) => t !== tipo) })} />
            {tipo} <small>({n})</small>
          </label>
        ))}
        <span>Ritmo</span>
        <div className="ressoa-yt__types" role="radiogroup" aria-label="Ritmo das animações">
          {DENSITIES.map(([v, label]) => (
            <button key={v} type="button" role="radio" aria-checked={settings.density === v} className={settings.density === v ? "active" : ""}
              disabled={busy} onClick={() => set({ density: v })}>{label}</button>
          ))}
        </div>
        <label>No máximo por corte <input type="number" min={1} max={8} value={settings.max} disabled={busy} onChange={(e) => set({ max: Number(e.target.value) })} /></label>
        <p className="ressoa-yt__hint">Biblioteca: {status.pieces.length} animações que servem em vídeo vertical.{" "}
          <button type="button" className="ressoa-pieces__link" disabled={busy} onClick={() => void connect()}>Trocar pasta</button></p>
      </fieldset>

      <fieldset className="ressoa-cap__group">
        <legend>Visual das animações</legend>
        <label>Estilo
          <select value={settings.theme.estilo ?? ""} disabled={busy} onChange={(e) => setTheme({ estilo: e.target.value || null })}>
            <option value="">Padrão da biblioteca</option>
            {status.estilos.map((s) => <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>)}
          </select>
        </label>
        {COLORS.map(([key, label, fallback]) => {
          const value = settings.theme.colors[key];
          return (
            <label key={key}>
              <input type="checkbox" checked={!!value} disabled={busy}
                onChange={(e) => setTheme({ colors: { ...settings.theme.colors, [key]: e.target.checked ? fallback : undefined } })} />
              {label}
              {value && <input type="color" aria-label={label} value={value} disabled={busy}
                onChange={(e) => setTheme({ colors: { ...settings.theme.colors, [key]: e.target.value } })} />}
            </label>
          );
        })}
        <label><input type="checkbox" checked={settings.theme.textura} disabled={busy} onChange={(e) => setTheme({ textura: e.target.checked })} /> Fundo com textura (pontilhado/papel do estilo); desmarcado = cor lisa</label>
        <label>Fonte dos títulos
          <select value={settings.theme.fonts.titulo ?? ""} disabled={busy} onChange={(e) => setTheme({ fonts: { ...settings.theme.fonts, titulo: e.target.value || null } })}>
            <FontOptions current={settings.theme.fonts.titulo} emptyLabel="A do estilo" />
          </select>
        </label>
        <label>Fonte do texto
          <select value={settings.theme.fonts.texto ?? ""} disabled={busy} onChange={(e) => setTheme({ fonts: { ...settings.theme.fonts, texto: e.target.value || null } })}>
            <FontOptions current={settings.theme.fonts.texto} emptyLabel="A do estilo" />
          </select>
        </label>
        <AddFonts disabled={busy} />
      </fieldset>

      <fieldset className="ressoa-cap__group ressoa-pieces__go">
        <legend>Gerar</legend>
        <div className="ressoa-ov__actions">
          <button type="button" className="primary" disabled={busy || !ids.length} onClick={() => void generate()}><Sparkles size={14} /> {busy ? "Gerando…" : "Gerar animações neste corte"}</button>
          {busy && <button type="button" onClick={() => void api.cancelPieces()}>Cancelar</button>}
          {!busy && <button type="button" onClick={() => setMessage(onClear())}>Tirar as animações</button>}
        </div>
        {busy && progress && <p className="ressoa-yt__hint" role="status">{progress}</p>}
        {message && <p className="ressoa-yt__hint" role="status">{message}</p>}
        <p className="ressoa-yt__hint">
          Usa créditos de IA. Na primeira vez o app baixa a biblioteca de movimento (GSAP) e as fontes que as peças pedem; depois fica
          guardado. Gerar de novo troca as animações deste corte. Ctrl+Z desfaz.
        </p>
      </fieldset>
    </div>
  );
}
