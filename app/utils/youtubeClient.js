const resolveApiUrl = () => {
  if (process.env.REACT_APP_API_URL) {
    return process.env.REACT_APP_API_URL.replace(/\/$/, '');
  }
  const { protocol, hostname, port } = window.location;
  if (port === '3005') {
    return `${protocol}//${hostname}:3005`;
  }
  return `${protocol}//${hostname}${port ? `:${port}` : ''}`;
};

const API_URL = resolveApiUrl();
// Backend ressoa: canais/videos/transcricoes vivem sob /api/youtube (tenant-scoped).
const BASE = `${API_URL}/api/youtube`;

const authHeaders = () => {
  const token = localStorage.getItem('token');
  return token ? { Authorization: `Bearer ${token}` } : {};
};

const jsonHeaders = () => ({
  'Content-Type': 'application/json',
  ...authHeaders(),
});

async function parseOrThrow(res, fallbackMessage) {
  if (res.ok) {
    if (res.status === 204) return null;
    return res.json();
  }
  const data = await res.json().catch(() => ({}));
  throw new Error(data?.message || data?.erro || fallbackMessage);
}

export const fetchChannels = async () => {
  const res = await fetch(`${BASE}/channels`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar canais');
};

export const updateChannel = async (id, payload) => {
  const res = await fetch(`${BASE}/channels/${id}`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify(payload),
  });
  return parseOrThrow(res, 'Falha ao atualizar canal');
};

export const deleteChannel = async (id) => {
  const res = await fetch(`${BASE}/channels/${id}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  return parseOrThrow(res, 'Falha ao remover canal');
};

export const startChannelOAuth = async (ownerName, channelId = null) => {
  const res = await fetch(`${BASE}/channels/oauth/start`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ ownerName, channelId }),
  });
  return parseOrThrow(res, 'Falha ao iniciar autorização OAuth');
};

export const fetchChannelVideos = async (channelId, {
  search, limit = 50, offset = 0, includeIgnored = false, ignoreReason,
} = {}) => {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  if (includeIgnored) params.set('includeIgnored', 'true');
  if (ignoreReason) params.set('ignoreReason', ignoreReason);
  const res = await fetch(`${BASE}/channels/${channelId}/videos?${params.toString()}`, {
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao carregar vídeos');
};

export const toggleVideoIgnored = async (id, ignored) => {
  const res = await fetch(`${BASE}/videos/${id}/ignored`, {
    method: 'PATCH',
    headers: jsonHeaders(),
    body: JSON.stringify({ ignored }),
  });
  return parseOrThrow(res, 'Falha ao alternar vídeo ignorado');
};

export const syncChannelVideos = async (channelId, maxPages = 5) => {
  const res = await fetch(`${BASE}/channels/${channelId}/sync`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ maxPages }),
  });
  return parseOrThrow(res, 'Falha ao sincronizar vídeos');
};

export const uploadVideoAudio = async (videoId, file) => {
  const form = new FormData();
  form.append('audio', file);
  const res = await fetch(`${BASE}/videos/${videoId}/audio`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  return parseOrThrow(res, 'Falha ao enviar audio');
};

// Upload de video avulso (Fase 7): sobe o arquivo, o backend extrai o audio e cria
// o video no canal virtual "Uploads manuais". Retorna { video, channelId, transcript, warning }.
export const uploadVideoFile = async (file, title) => {
  const form = new FormData();
  form.append('video', file);
  if (title) form.append('title', title);
  const res = await fetch(`${BASE}/videos/upload`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  return parseOrThrow(res, 'Falha ao enviar vídeo');
};

// Importa um video por URL (YouTube etc.): o backend baixa com yt-dlp e cria o
// video no canal "Uploads manuais". Retorna { video, channelId, transcript, warning }.
export const importVideoFromUrl = async (url, title) => {
  const res = await fetch(`${BASE}/videos/from-url`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ url, title: title || undefined }),
  });
  return parseOrThrow(res, 'Falha ao importar vídeo do link');
};

export const transcribeVideoNow = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/transcribe`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao transcrever audio anexado');
};

export const deleteVideoMedia = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/media/delete`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao excluir mídia do servidor');
};

export const queueVideoForHelper = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/transcript/enqueue`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao enfileirar vídeo');
};

export const reactivateFailedTranscript = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/transcript/reactivate`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao reativar transcrição');
};

export const deleteVideo = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  return parseOrThrow(res, 'Falha ao excluir vídeo');
};

export const fetchTranscripts = async ({
  status, channelId, published, speaker, limit = 50, offset = 0
} = {}) => {
  const params = new URLSearchParams();
  if (status) params.set('status', status);
  if (channelId) params.set('channelId', channelId);
  if (published !== undefined) params.set('published', String(published));
  if (speaker) params.set('speaker', speaker);
  params.set('limit', String(limit));
  params.set('offset', String(offset));
  const res = await fetch(`${BASE}/transcripts?${params.toString()}`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar transcricoes');
};

export const fetchTranscriptSpeakers = async (search) => {
  const params = new URLSearchParams();
  if (search) params.set('search', search);
  const qs = params.toString();
  const res = await fetch(`${BASE}/transcripts/speakers${qs ? `?${qs}` : ''}`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar oradores');
};

export const fetchTranscriptById = async (id) => {
  const res = await fetch(`${BASE}/transcripts/${id}`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar transcrição');
};

// URL do ÁUDIO do vídeo para o <audio> da tela de transcrição (token via query -> range/seek).
export const videoAudioUrl = (videoId) => {
  const token = localStorage.getItem('token');
  return `${BASE}/videos/${videoId}/audio${token ? `?token=${encodeURIComponent(token)}` : ''}`;
};

// Exporta a transcrição inteira (format: 'srt' | 'vtt' | 'txt' | 'txt-tc') como download.
export const downloadTranscriptExport = async (id, format, filename) => {
  const fmt = format || 'srt';
  const res = await fetch(`${BASE}/transcripts/${id}/export?format=${encodeURIComponent(fmt)}`, { headers: authHeaders() });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.message || 'Falha ao exportar a transcrição');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || `transcricao.${fmt === 'vtt' ? 'vtt' : fmt === 'srt' ? 'srt' : 'txt'}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};

export const fetchTranscriptProgress = async (id) => {
  const res = await fetch(`${BASE}/transcripts/${id}/progress`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar progresso');
};

export const fetchTranscriptProgressBatch = async (ids) => {
  if (!ids || !ids.length) return [];
  const res = await fetch(`${BASE}/transcripts/progress?ids=${encodeURIComponent(ids.join(','))}`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar progresso em lote');
};

export const updateTranscript = async (id, payload) => {
  const res = await fetch(`${BASE}/transcripts/${id}`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify(payload),
  });
  return parseOrThrow(res, 'Falha ao atualizar transcrição');
};

export const deleteTranscript = async (id) => {
  const res = await fetch(`${BASE}/transcripts/${id}`, {
    method: 'DELETE',
    headers: authHeaders(),
  });
  return parseOrThrow(res, 'Falha ao remover transcrição');
};

export const cancelTranscript = async (id) => {
  const res = await fetch(`${BASE}/transcripts/${id}/cancel`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao cancelar transcrição');
};

export const regenerateSummary = async (id) => {
  const res = await fetch(`${BASE}/transcripts/${id}/regenerate-summary`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao regenerar resumo');
};

// ----- Recortes / Shorts -----

export const requestClips = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/clips/request`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao solicitar recortes');
};

export const suggestClips = async (videoId, options = {}) => {
  const res = await fetch(`${BASE}/videos/${videoId}/clips/suggest`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(options),
  });
  return parseOrThrow(res, 'Falha ao sugerir recortes');
};

export const fetchClips = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/clips`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar recortes');
};

// Cria um recorte manual (a partir de um gancho, ou da seleção da transcrição).
export const createClip = async (videoId, payload) => {
  const res = await fetch(`${BASE}/videos/${videoId}/clips`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(payload),
  });
  return parseOrThrow(res, 'Falha ao criar recorte');
};

export const updateClip = async (clipId, payload) => {
  const res = await fetch(`${BASE}/clips/${clipId}`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify(payload),
  });
  return parseOrThrow(res, 'Falha ao editar recorte');
};

export const deleteClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}`, { method: 'DELETE', headers: authHeaders() });
  return parseOrThrow(res, 'Falha ao remover recorte');
};

export const approveClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/approve`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao aprovar recorte');
};

export const discardClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/discard`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao descartar recorte');
};

export const renderClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/render`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao renderizar recorte');
};

export const cancelRenderClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/render/cancel`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao cancelar render');
};

// Sugere palavras de destaque para a legenda (heurística no backend). Retorna string[].
export const fetchHighlightSuggestions = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/highlight-suggestions`, { headers: jsonHeaders() });
  const data = await parseOrThrow(res, 'Falha ao sugerir palavras de destaque');
  return (data && data.words) || [];
};

// ----- Edição dinâmica da legenda: timeline por trecho (Fase 19) -----

// Diretor de IA: gera e salva o timeline (animação/energia variando por trecho). Retorna { tracks }.
export const suggestCaptionPlan = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/caption-plan/suggest`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao gerar a edição dinâmica');
};

// Salva o timeline editado (plan = { tracks:[...] }, ou null para limpar).
export const saveCaptionPlan = async (clipId, plan) => {
  const res = await fetch(`${BASE}/clips/${clipId}/caption-plan`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify({ plan }),
  });
  return parseOrThrow(res, 'Falha ao salvar a edição dinâmica');
};

// ----- Produção em 1 clique (Fase 21) -----

// Inicia a produção automática do vídeo. opts: { count, render }. Retorna o job (status/progresso).
export const startAutoProduce = async (videoId, opts = {}) => {
  const res = await fetch(`${BASE}/videos/${videoId}/auto-produce`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ count: opts.count, render: opts.render, rules: opts.rules }),
  });
  return parseOrThrow(res, 'Falha ao iniciar a produção automática');
};

// Status da produção automática (poll).
export const fetchAutoProduceStatus = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/auto-produce`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao consultar a produção automática');
};

// ----- Motion graphics (Remotion) — Fase 22 -----

// Diretor de IA: gera e salva os elementos de motion (tarjas, chips, barra). Retorna { elements, color }.
export const suggestMotion = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/motion/suggest`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao gerar o motion graphics');
};

// Salva os elementos editados (elements = [...], ou [] p/ limpar) + cor. Retorna { elements, color }.
export const saveMotion = async (clipId, elements, color) => {
  const res = await fetch(`${BASE}/clips/${clipId}/motion`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify({ elements, ...(color ? { color } : {}) }),
  });
  return parseOrThrow(res, 'Falha ao salvar o motion graphics');
};

// Detecta referências bíblicas na fala e cria cards de versículo. Retorna { added, elements }.
export const suggestVerseCards = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/verses/suggest`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao detectar versículos');
};

// ----- Palavras de destaque (kinetic emphasis) — Fase 20 -----

// Diretor de IA: gera e salva as palavras de destaque (posição/tamanho/animação/emoção).
// Retorna { items, anchor, provider }.
export const suggestEmphasisWords = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/emphasis/suggest`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao gerar as palavras de destaque');
};

// Salva os itens editados (items = [...], ou [] para limpar) + a cor única. Retorna { items, anchor, color }.
export const saveEmphasisWords = async (clipId, items, color) => {
  const res = await fetch(`${BASE}/clips/${clipId}/emphasis`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify({ items, ...(color ? { color } : {}) }),
  });
  return parseOrThrow(res, 'Falha ao salvar as palavras de destaque');
};

// Ênfase guiada pela VOZ: energia do áudio por palavra → destaques. Retorna { items, anchor, color }.
export const suggestEmphasisFromVoice = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/emphasis/voice`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha na ênfase por voz');
};

// Recalcula a âncora do sujeito (detecção rosto/ombros) e reposiciona os itens. Retorna { items, anchor }.
export const refreshEmphasisAnchor = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/emphasis/anchor`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao detectar a posição do sujeito');
};

export const suggestClipStyle = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/style/suggest`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao sugerir estilo da legenda');
};

export const setClipStyle = async (clipId, plan) => {
  const res = await fetch(`${BASE}/clips/${clipId}/style`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify({ plan }),
  });
  return parseOrThrow(res, 'Falha ao definir estilo da legenda');
};

export const previewClipFrames = async (clipId, plan, win) => {
  const res = await fetch(`${BASE}/clips/${clipId}/preview-frames`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ ...(plan ? { plan } : {}), ...(win || {}) }),
  });
  return parseOrThrow(res, 'Falha ao gerar prévia do enquadramento');
};

// Renderiza a prévia EM VÍDEO (baixa resolução) do trecho no layout atual.
// opts: { engine: 'libass'|'remotion', maxSeconds } — "Reproduzir" força libass rápido;
// "Prévia real" usa o motor do recorte (pode ser Remotion) num trecho curto.
export const previewClipVideo = async (clipId, plan, win, opts = {}) => {
  const res = await fetch(`${BASE}/clips/${clipId}/preview-video`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({
      ...(plan ? { plan } : {}),
      ...(win || {}),
      ...(opts.engine ? { engine: opts.engine } : {}),
      ...(opts.maxSeconds ? { maxSeconds: opts.maxSeconds } : {}),
      ...(opts.real ? { real: true } : {}),
    }),
  });
  return parseOrThrow(res, 'Falha ao gerar prévia em vídeo');
};

// Progresso da geração da prévia (poll enquanto compõe). { pct, phase, idle? }.
export const fetchClipPreviewProgress = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/preview-video/progress`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao consultar o progresso da prévia');
};

// Frame cru do vídeo-fonte (16:9) para o editor visual de recorte (arrastar o retângulo).
export const fetchClipSourceFrame = async (clipId, win) => {
  const res = await fetch(`${BASE}/clips/${clipId}/source-frame`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(win || {}),
  });
  return parseOrThrow(res, 'Falha ao carregar frame do vídeo');
};

// Detecta o rosto do orador (OpenCV no servidor) e devolve { found, speakerCrop, faceBox }.
export const detectSpeaker = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/detect-speaker`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao detectar o orador');
};

// ----- Capa do Reels (Fase 17) -----

// Sugere capas (frames do corte no 9:16). Aceita o plano não-salvo do editor. Retorna { covers:[{atSeconds,image}] }.
export const suggestClipCovers = async (clipId, plan, count) => {
  const res = await fetch(`${BASE}/clips/${clipId}/cover/suggest`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ ...(plan ? { plan } : {}), ...(count ? { count } : {}) }),
  });
  return parseOrThrow(res, 'Falha ao sugerir capas');
};

// Define a capa a partir de um frame do corte (tempo em segundos).
export const setClipCoverFrame = async (clipId, atSeconds, plan) => {
  const res = await fetch(`${BASE}/clips/${clipId}/cover/frame`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify({ atSeconds, ...(plan ? { plan } : {}) }),
  });
  return parseOrThrow(res, 'Falha ao definir a capa');
};

// Envia uma imagem de capa (o backend re-encoda para JPG 9:16).
export const uploadClipCover = async (clipId, file) => {
  const form = new FormData();
  form.append('cover', file);
  const res = await fetch(`${BASE}/clips/${clipId}/cover/upload`, {
    method: 'POST',
    headers: authHeaders(),
    body: form,
  });
  return parseOrThrow(res, 'Falha ao enviar a capa');
};

export const deleteClipCover = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/cover`, { method: 'DELETE', headers: authHeaders() });
  return parseOrThrow(res, 'Falha ao remover a capa');
};

// URL da capa para <img> (token via query -> autenticado aceita na query). `v` = cache-buster.
export const clipCoverUrl = (clipId, version) => {
  const token = localStorage.getItem('token');
  const params = new URLSearchParams();
  if (token) params.set('token', token);
  if (version) params.set('v', String(new Date(version).getTime() || version));
  const qs = params.toString();
  return `${BASE}/clips/${clipId}/cover${qs ? `?${qs}` : ''}`;
};

// URL do VÍDEO-FONTE para o <video> do editor (token via query -> streaming com range/seek).
export const clipSourceVideoUrl = (clipId) => {
  const token = localStorage.getItem('token');
  return `${BASE}/clips/${clipId}/source-file${token ? `?token=${encodeURIComponent(token)}` : ''}`;
};

// Waveform (PNG base64) do áudio do vídeo-fonte para o fundo da timeline.
export const fetchClipWaveform = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/waveform`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao gerar a forma de onda');
};

// Duplica o recorte.
export const duplicateClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/duplicate`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao duplicar recorte');
};

// Busca um recorte por id (para a página do editor).
export const fetchClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar recorte');
};

// Transcrição (segmentos + palavras com timecode) do vídeo-fonte do recorte, para o
// painel clicável do editor (Fase 15). Retorna { segments, words, language, status }.
export const fetchClipTranscript = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/transcript`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar a transcrição do recorte');
};

// Corrige o texto de um trecho da transcrição (palavra errada) — re-sincroniza a legenda.
export const updateClipTranscriptSegment = async (clipId, index, text) => {
  const res = await fetch(`${BASE}/clips/${clipId}/transcript/segment`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify({ index, text }),
  });
  return parseOrThrow(res, 'Falha ao corrigir a transcrição');
};

// Galeria "Cortes": todos os recortes do contrato (filtra por status, ex.: 'rendered').
export const fetchAllClips = async (status) => {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  const res = await fetch(`${BASE}/clips${qs}`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar cortes');
};

// Busca o arquivo da prévia (exige Authorization) como object URL para usar em <video>.
export const fetchClipPreviewBlobUrl = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/preview-video/file`, { headers: authHeaders() });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.message || 'Falha ao carregar prévia em vídeo');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
};

export const publishClip = async (clipId, options = {}) => {
  const res = await fetch(`${BASE}/clips/${clipId}/publish`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(options),
  });
  return parseOrThrow(res, 'Falha ao publicar recorte');
};

export const unpublishClip = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/unpublish`, { method: 'POST', headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao excluir publicação do recorte');
};

// O arquivo do clip exige Authorization; buscamos como blob e devolvemos um object URL
// (usar em <video src> e revogar com URL.revokeObjectURL quando trocar).
export const fetchClipBlobUrl = async (clipId) => {
  const res = await fetch(`${BASE}/clips/${clipId}/file`, { headers: authHeaders() });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.message || 'Falha ao carregar arquivo do recorte');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
};

// Baixa o SRT do trecho do recorte (legenda com tempos relativos ao corte).
export const downloadClipSrt = async (clipId, filename = 'recorte.srt') => {
  const res = await fetch(`${BASE}/clips/${clipId}/subtitles.srt`, { headers: authHeaders() });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data?.message || 'Falha ao exportar a legenda (SRT)');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};

export const downloadClipFile = async (clipId, filename = 'recorte.mp4') => {
  const url = await fetchClipBlobUrl(clipId);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
};

// ----- Análise do vídeo: hub + capítulos/ganchos (Fases 12-14) -----

// "Resultado da Análise" (hub por vídeo): contadores + capítulos + ganchos + estado.
export const fetchVideoAnalysis = async (videoId) => {
  const res = await fetch(`${BASE}/videos/${videoId}/analysis`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar a análise do vídeo');
};

// Gera (ou regenera) capítulos temáticos + ganchos pontuados via IA. Síncrono.
export const generateVideoInsights = async (videoId, options = {}) => {
  const res = await fetch(`${BASE}/videos/${videoId}/insights/generate`, {
    method: 'POST',
    headers: jsonHeaders(),
    body: JSON.stringify(options),
  });
  return parseOrThrow(res, 'Falha ao gerar a análise do vídeo');
};

// ----- Configuracoes de analise (Fase 8) -----

export const fetchVideoSettings = async () => {
  const res = await fetch(`${BASE}/video-settings`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao carregar configurações de análise');
};

export const updateVideoSettings = async (analysisInstructions, productionRules) => {
  const res = await fetch(`${BASE}/video-settings`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify({ analysisInstructions, productionRules }),
  });
  return parseOrThrow(res, 'Falha ao salvar configurações de análise');
};

export const updateVideoAnalysisInstructions = async (videoId, analysisInstructionsOverride) => {
  const res = await fetch(`${BASE}/videos/${videoId}/analysis-instructions`, {
    method: 'PUT',
    headers: jsonHeaders(),
    body: JSON.stringify({ analysisInstructionsOverride }),
  });
  return parseOrThrow(res, 'Falha ao salvar instruções do vídeo');
};

export const fetchWorkerStatus = async () => {
  const res = await fetch(`${BASE}/transcripts/worker/status`, { headers: jsonHeaders() });
  return parseOrThrow(res, 'Falha ao consultar worker');
};

export const runWorkerOnce = async () => {
  const res = await fetch(`${BASE}/transcripts/worker/run`, {
    method: 'POST',
    headers: jsonHeaders(),
  });
  return parseOrThrow(res, 'Falha ao rodar worker');
};
