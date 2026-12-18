// RESSOA: "Meus modelos de edição" — o que o Estudar edição criou (ou a pessoa salvou): o recorte (vídeo numa caixa
// sobre um fundo, ou tela cheia) + o estilo da legenda. Ficam guardados neste computador e aparecem na aba Recorte.
import { BUILT_IN_TEMPLATES, normalizeTemplate, type CaptionTemplate } from "../captions/templates";
import { DEFAULT_RECORTE, normalizeRecorte, type RecorteSettings } from "./recorte";
import { BUILT_IN_EDITS, normalizeEdit, type EditTemplate } from "./applyEdit";

export interface EditModel {
  id: string;
  name: string;
  description: string;
  /** null = o vídeo fica em tela cheia (sem caixa). */
  recorte: RecorteSettings | null;
  legenda: CaptionTemplate | null;
  /** Zoom, cor, transições, sons e trilha (null = não mexe na edição). */
  edit: EditTemplate | null;
  /**
   * Legenda especial em trechos que a IA escolhe em cada corte (quantos por corte). `template` vem junto quando o
   * modelo não é um dos que o app tem (ex.: lido no Estudar edição); senão vale o `templateId`.
   */
  especial?: { templateId: string; perCut: number; template?: CaptionTemplate } | null;
  /** Estilo que vem com o app (não dá para apagar). */
  builtIn?: boolean;
  createdAt: string;
}

const KEY = "ressoa.editModels";
export const MAX_EDIT_MODELS = 30;

const num = (v: unknown, fallback: number) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/** Converte o modelo que a IA devolveu (campos do servidor, em português) para os do editor. */
export function modelFromStudy(raw: unknown, now = new Date()): EditModel {
  const t = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const r = (t.recorte && typeof t.recorte === "object" ? t.recorte : {}) as Record<string, unknown>;
  const box = (r.caixa && typeof r.caixa === "object" ? r.caixa : {}) as Record<string, unknown>;
  const id = `estudo-${now.getTime().toString(36)}`;
  const tr = (r.trecho && typeof r.trecho === "object" ? r.trecho : null) as { inicio?: unknown; fim?: unknown } | null;
  const span = tr ? { start: num(tr.inicio, 0), end: num(tr.fim, 1) } : null;
  const recorte = r.usar === true
    ? normalizeRecorte({
      ...DEFAULT_RECORTE,
      shape: r.automatica === true ? "auto" : "personalizada",
      customBox: { x: num(box.x, 40), y: num(box.y, 410), w: num(box.largura, 1000), h: num(box.altura, 1100) },
      radius: num(r.cantos, DEFAULT_RECORTE.radius),
      shadow: r.sombra !== false,
      background: { kind: "cor", color: typeof r.fundo === "string" ? r.fundo : DEFAULT_RECORTE.background.color },
      popOut: r.pessoaSaindo === true,
      bwIntro: r.pbAbertura === true,
      bwOutro: r.pbFechamento === true,
      cropTop: num(r.cortarEmCima, 0),
      cropBottom: num(r.cortarEmbaixo, 0),
      ...(span ? { span } : {}),
    })
    : null;
  const name = typeof t.name === "string" && t.name.trim() ? t.name.trim().slice(0, 60) : "Modelo estudado";
  const captions = studyCaptions(t, id, name);
  const legenda = captions.find((c) => c.role === "principal")?.template ?? null;
  const trechos = captions.find((c) => c.role === "trechos");
  return {
    id, name, description: typeof t.description === "string" ? t.description.slice(0, 240) : "", recorte, legenda,
    edit: editFromStudy(t.edicao, id, name),
    especial: trechos ? { templateId: trechos.template.id, perCut: trechos.perCut, template: trechos.template } : null,
    createdAt: now.toISOString(),
  };
}

export type CaptionRole = "trechos" | "destaque" | "pb" | "abertura" | "fechamento" | "outro";
export const CAPTION_ROLE_LABEL: Record<CaptionRole, string> = {
  trechos: "Trechos fortes", destaque: "Palavra em destaque", pb: "No preto e branco", abertura: "Abertura", fechamento: "Fechamento", outro: "Outro tipo",
};

export interface StudyCaption {
  role: CaptionRole | "principal";
  /** Quando aparece no vídeo de referência. */
  when: string;
  perCut: number;
  template: CaptionTemplate;
}

/** Os tipos de legenda que o estudo achou: a principal e as outras (cada uma vira um modelo de legenda próprio). */
export function studyCaptions(raw: unknown, modelId: string, name: string): StudyCaption[] {
  const t = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: StudyCaption[] = [];
  if (t.legenda && typeof t.legenda === "object") {
    out.push({ role: "principal", when: "a maior parte do vídeo", perCut: 0, template: normalizeTemplate({ ...(t.legenda as object), id: `${modelId}-legenda`, name, builtIn: false }, BUILT_IN_TEMPLATES[0]) });
  }
  const extras = Array.isArray(t.legendasExtras) ? t.legendasExtras : [];
  extras.slice(0, 4).forEach((x, i) => {
    const e = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
    if (!e.legenda || typeof e.legenda !== "object") return;
    const role = (Object.keys(CAPTION_ROLE_LABEL) as CaptionRole[]).includes(e.papel as CaptionRole) ? e.papel as CaptionRole : "outro";
    const label = `${name} · ${CAPTION_ROLE_LABEL[role]}`.slice(0, 60);
    out.push({
      role,
      when: typeof e.quando === "string" ? e.quando.slice(0, 200) : "",
      perCut: Math.min(4, Math.max(1, Math.round(num(e.porCorte, 1)))),
      template: normalizeTemplate({ ...(e.legenda as object), id: `${modelId}-${role}-${i}`, name: label, builtIn: false }, BUILT_IN_TEMPLATES[0]),
    });
  });
  return out;
}

const SOUND_IDS = {
  transicao: { whoosh: "sound-whoosh", impacto: "sound-impact", subida: "ressoa-riser", nenhum: "nenhum" },
  destaque: { pop: "sound-pop", toque: "ressoa-tick", nenhum: "nenhum" },
  pb: { grave: "ressoa-boom", impacto: "sound-impact", nenhum: "nenhum" },
} as const;
const soundOf = <K extends keyof typeof SOUND_IDS>(kind: K, v: unknown, fallback: string): string =>
  (SOUND_IDS[kind] as Record<string, string>)[String(v)] ?? fallback;

/** Edição que a IA leu no vídeo (campos do servidor, em português) → modelo de edição do app. */
export function editFromStudy(raw: unknown, id: string, name: string): EditTemplate | null {
  if (!raw || typeof raw !== "object") return null;
  const e = raw as Record<string, any>;
  const base = BUILT_IN_EDITS.find((x) => x.id === "calmo") ?? BUILT_IN_EDITS[0];
  const zoom = e.zoom && typeof e.zoom === "object" ? e.zoom : {};
  const tr = e.transicoes && typeof e.transicoes === "object" ? e.transicoes : {};
  const music = e.trilha && typeof e.trilha === "object" ? e.trilha : {};
  const sd = e.somDetalhe && typeof e.somDetalhe === "object" ? e.somDetalhe : {};
  const emphasisSound = soundOf("destaque", sd.destaque, "nenhum");
  return normalizeEdit({
    ...base, id: `${id}-edicao`, name, description: "Edição lida no vídeo de referência.", builtIn: false,
    video: { ...base.video, look: e.visual ?? base.video.look, momentoPB: e.momentoPB === true,
      zoom: { enabled: zoom.ativo === true, density: zoom.ritmo ?? base.video.zoom.density, strength: zoom.forca ?? base.video.zoom.strength, punchOnEmphasis: zoom.batidaNosDestaques === true } },
    transitions: {
      ...base.transitions, enabled: tr.ativo === true, style: tr.tipo ?? base.transitions.style, color: tr.cor ?? base.transitions.color,
      maxPerCut: Math.min(6, Math.max(1, Math.round(num(tr.quantidade, base.transitions.maxPerCut)))), onJoins: tr.nasEmendas === true,
      silhouette: tr.silhueta === true,
    },
    sounds: {
      ...base.sounds, enabled: e.sons === true,
      transition: soundOf("transicao", sd.transicao, base.sounds.transition), emphasis: emphasisSound, pb: soundOf("pb", sd.pb, base.sounds.pb),
      maxEmphasis: emphasisSound === "nenhum" ? 0 : 3,
    },
    music: { ...base.music, enabled: music.ativo === true, mood: music.clima ?? base.music.mood, volume: music.volume === "baixa" ? 0.3 : base.music.volume },
  }, base);
}

function normalizeModel(input: unknown): EditModel | null {
  const m = (input && typeof input === "object" ? input : null) as Partial<EditModel> | null;
  if (!m || typeof m.id !== "string" || typeof m.name !== "string") return null;
  return {
    id: m.id.slice(0, 60),
    name: m.name.slice(0, 60),
    description: typeof m.description === "string" ? m.description.slice(0, 240) : "",
    recorte: m.recorte ? normalizeRecorte(m.recorte) : null,
    legenda: m.legenda ? normalizeTemplate(m.legenda) : null,
    edit: m.edit ? normalizeEdit(m.edit) : null,
    especial: m.especial && typeof m.especial === "object" && typeof m.especial.templateId === "string"
      ? {
        templateId: m.especial.templateId.slice(0, 60),
        perCut: Math.min(4, Math.max(1, Math.round(Number(m.especial.perCut) || 1))),
        ...(m.especial.template && typeof m.especial.template === "object" ? { template: normalizeTemplate(m.especial.template) } : {}),
      }
      : null,
    createdAt: typeof m.createdAt === "string" ? m.createdAt : new Date(0).toISOString(),
  };
}

export function loadEditModels(): EditModel[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || "[]");
    return Array.isArray(list) ? list.map(normalizeModel).filter((m): m is EditModel => !!m).slice(0, MAX_EDIT_MODELS) : [];
  } catch {
    return [];
  }
}

export function saveEditModel(model: EditModel): EditModel[] {
  const next = [model, ...loadEditModels().filter((m) => m.id !== model.id)].slice(0, MAX_EDIT_MODELS);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export function deleteEditModel(id: string): EditModel[] {
  const next = loadEditModels().filter((m) => m.id !== id);
  localStorage.setItem(KEY, JSON.stringify(next));
  return next;
}
