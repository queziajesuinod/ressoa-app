const fs = require('fs');
const videoClipService = require('../services/videoClipService');
const videoClipStyleService = require('../services/videoClipStyleService');
const videoClipPreviewService = require('../services/videoClipPreviewService');
const videoClipRenderService = require('../services/videoClipRenderService');
const clipStorageService = require('../services/clipStorageService');
const faceDetectionService = require('../services/faceDetectionService');
const videoSubtitleService = require('../services/videoSubtitleService');
const videoClipCoverService = require('../services/videoClipCoverService');
const captionDirectorService = require('../services/captionDirectorService');
const emphasisWordsService = require('../services/emphasisWordsService');
const motionGraphicsService = require('../services/motionGraphicsService');
const verseCardService = require('../services/verseCardService');
const autoProduceService = require('../services/autoProduceService');
const llmJson = require('../services/llmJsonService');

// Rotas AUTENTICADAS de RECORTES (Fase 9). autenticado + tenantContext -> req.models.
// A sugestao chama a LLM de forma sincrona (o admin ve um spinner); as demais sao CRUD.

async function sugerir(req, res) {
  try {
    if (!llmJson.hasConfiguredProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para sugerir recortes.' });
    }
    const { count, minSeconds, maxSeconds } = req.body || {};
    const result = await videoClipService.suggestAndSave(req.models, req.params.videoId, { count, minSeconds, maxSeconds });
    return res.status(200).json({ items: result.clips, provider: result.provider });
  } catch (err) {
    console.error('[videoClip] sugerir:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

async function listar(req, res) {
  try {
    const items = await videoClipService.listClips(req.models, req.params.videoId);
    return res.status(200).json({ items });
  } catch (err) {
    console.error('[videoClip] listar:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

// Cria um recorte MANUAL (gancho, seleção de transcrição). Nasce 'approved'.
async function criar(req, res) {
  try {
    const clip = await videoClipService.createClip(req.models, req.params.videoId, req.body || {});
    return res.status(201).json(clip);
  } catch (err) {
    console.error('[videoClip] criar:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Galeria "Cortes": todos os recortes do contrato (filtra por ?status=, ex.: rendered).
async function listarTodos(req, res) {
  try {
    const items = await videoClipService.listAllClips(req.models, { status: req.query.status });
    return res.status(200).json({ items });
  } catch (err) {
    console.error('[videoClip] listarTodos:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

// Um recorte por id (com o vídeo + duração) — usado pela página do editor.
async function buscar(req, res) {
  try {
    const clip = await req.models.VideoClip.findByPk(req.params.clipId, {
      include: [{ model: req.models.YoutubeVideo, as: 'video', attributes: ['id', 'title', 'durationSeconds', 'videoPath'] }],
    });
    if (!clip) return res.status(404).json({ message: 'Recorte não encontrado' });
    const json = clip.toJSON();
    if (json.video) json.video.hasSource = Boolean(json.video.videoPath);
    delete json.video?.videoPath;
    return res.status(200).json(json);
  } catch (err) {
    return res.status(500).json({ message: err.message });
  }
}

// Transcrição (segmentos + palavras) do vídeo-fonte do recorte, para o painel
// clicável do editor (selecionar trechos com timecode para montar o corte).
async function transcript(req, res) {
  try {
    const clip = await req.models.VideoClip.findByPk(req.params.clipId, { attributes: ['id', 'youtubeVideoId'] });
    if (!clip) return res.status(404).json({ message: 'Recorte não encontrado' });
    const t = await req.models.VideoTranscript.findOne({
      where: { youtubeVideoId: clip.youtubeVideoId },
      attributes: ['id', 'language', 'status', 'segments', 'words'],
    });
    if (!t) return res.status(200).json({ segments: [], words: [], language: null, status: null });
    return res.status(200).json({
      segments: Array.isArray(t.segments) ? t.segments : [],
      words: Array.isArray(t.words) ? t.words : [],
      language: t.language || null,
      status: t.status,
    });
  } catch (err) {
    console.error('[videoClip] transcript:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

// Corrige o texto de um trecho da transcrição (palavra errada) + re-sincroniza as words.
async function corrigirTranscricao(req, res) {
  try {
    const { index, text } = req.body || {};
    const result = await videoClipService.updateTranscriptSegment(req.models, req.params.clipId, index, text);
    return res.status(200).json({ ok: true, segments: result.segments, words: result.words });
  } catch (err) {
    console.error('[videoClip] corrigirTranscricao:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

async function solicitar(req, res) {
  try {
    const video = await videoClipService.requestClips(req.models, req.params.videoId);
    return res.status(200).json({ id: video.id, clipsRequested: video.clipsRequested });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

async function atualizar(req, res) {
  try {
    const clip = await videoClipService.updateClip(req.models, req.params.clipId, req.body || {});
    return res.status(200).json(clip);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

async function aprovar(req, res) {
  try {
    const clip = await videoClipService.setStatus(req.models, req.params.clipId, 'approve');
    return res.status(200).json(clip);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

async function descartar(req, res) {
  try {
    const clip = await videoClipService.setStatus(req.models, req.params.clipId, 'discard');
    return res.status(200).json(clip);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

async function remover(req, res) {
  try {
    await videoClipService.removeClip(req.models, req.tenantSchema, req.params.clipId);
    return res.status(204).send();
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// Exporta o SRT do trecho do recorte (tempos relativos ao início do corte).
async function exportarSrt(req, res) {
  try {
    const clip = await req.models.VideoClip.findByPk(req.params.clipId);
    if (!clip) return res.status(404).json({ message: 'Recorte não encontrado' });
    const transcript = await req.models.VideoTranscript.findOne({
      where: { youtubeVideoId: clip.youtubeVideoId },
      attributes: ['segments', 'words'],
    });
    if (!transcript) return res.status(404).json({ message: 'Vídeo sem transcrição' });

    const srt = videoSubtitleService.buildClipSrt(transcript, {
      start: Number(clip.startSeconds), end: Number(clip.endSeconds),
    });
    if (!srt.trim()) return res.status(400).json({ message: 'Nenhuma legenda no trecho deste recorte' });

    const filename = `${(clip.title || 'recorte').replace(/[^\w-]+/g, '_').slice(0, 60) || 'recorte'}.srt`;
    res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    return res.status(200).send(srt);
  } catch (err) {
    console.error('[videoClip] exportarSrt:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

// ───────────────────────── Estilo / Reels (Fase 10) ─────────────────────────

// Sugere um plano de estilo via IA (não persiste; o usuário revisa e salva).
async function sugerirEstilo(req, res) {
  try {
    if (!llmJson.hasConfiguredProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para sugerir estilo.' });
    }
    const plan = await videoClipStyleService.suggestStyle(req.models, req.params.clipId);
    return res.status(200).json({ plan });
  } catch (err) {
    console.error('[videoClip] sugerirEstilo:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Sugere palavras de destaque (heurística: legenda + título + fala do trecho).
async function sugerirDestaques(req, res) {
  try {
    const words = await videoClipStyleService.suggestHighlights(req.models, req.params.clipId);
    return res.status(200).json({ words });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// Salva o plano de estilo do recorte (normalizado).
async function definirEstilo(req, res) {
  try {
    const clip = await videoClipStyleService.setStyle(req.models, req.params.clipId, req.body && req.body.plan);
    return res.status(200).json({ id: clip.id, stylePlan: clip.stylePlan });
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// Gera a prévia do enquadramento 9:16 (um frame composto) para o plano atual.
function bodyWindow(req) {
  const b = req.body || {};
  return (b.start !== undefined || b.end !== undefined) ? { start: b.start, end: b.end } : undefined;
}

async function previewFrames(req, res) {
  try {
    const result = await videoClipPreviewService.generatePreview(
      req.models, req.params.clipId, req.body && req.body.plan, bodyWindow(req)
    );
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] previewFrames:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Streama o VÍDEO-FONTE completo (range) para o player do editor (scrub em tempo real).
async function sourceVideoFile(req, res) {
  try {
    const clip = await req.models.VideoClip.findByPk(req.params.clipId, {
      include: [{ model: req.models.YoutubeVideo, as: 'video' }],
    });
    if (!clip) return res.status(404).json({ message: 'Recorte não encontrado' });
    const video = clip.video || await req.models.YoutubeVideo.findByPk(clip.youtubeVideoId);
    if (!video || !video.videoPath) return res.status(404).json({ message: 'Vídeo-fonte não disponível no servidor' });
    if (!fs.existsSync(video.videoPath)) return res.status(410).json({ message: 'Arquivo do vídeo-fonte foi removido' });

    const stat = fs.statSync(video.videoPath);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');

    const { range } = req.headers;
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : stat.size - 1;
        if (Number.isFinite(start) && start < stat.size && end >= start) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          fs.createReadStream(video.videoPath, { start, end }).pipe(res);
          return null;
        }
      }
    }
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(video.videoPath).pipe(res);
    return null;
  } catch (err) {
    console.error('[videoClip] sourceVideoFile:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

// Waveform (forma de onda) do áudio do trecho, PNG base64, para o fundo da timeline.
async function waveform(req, res) {
  try {
    const result = await videoClipPreviewService.generateWaveform(req.models, req.params.clipId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] waveform:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Duplica o recorte (novo 'suggested', sem render/publicação).
async function duplicar(req, res) {
  try {
    const clip = await videoClipService.duplicateClip(req.models, req.params.clipId);
    return res.status(201).json(clip);
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// Detecta o rosto do orador (OpenCV) e devolve um recorte que o centraliza.
async function detectSpeaker(req, res) {
  try {
    const result = await faceDetectionService.detectSpeakerCrop(req.models, req.params.clipId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] detectSpeaker:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Frame cru do vídeo-fonte (16:9) para o editor visual de recorte.
async function sourceFrame(req, res) {
  try {
    const result = await videoClipPreviewService.generateSourceFrame(req.models, req.params.clipId, bodyWindow(req));
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] sourceFrame:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Renderiza a PRÉVIA EM VÍDEO (baixa resolução) do trecho no layout atual. Síncrono
// (o front mostra spinner) — o arquivo é buscado depois por previewVideoFile.
async function previewVideo(req, res) {
  try {
    const b = req.body || {};
    const opts = {
      engine: b.engine === 'remotion' || b.engine === 'libass' ? b.engine : undefined,
      maxSeconds: Number(b.maxSeconds) || undefined,
      real: b.real === true || b.real === 'true',
    };
    const result = await videoClipPreviewService.generatePreviewClip(
      req.models, req.tenantSchema, req.params.clipId, b.plan, bodyWindow(req), opts
    );
    return res.status(200).json({
      ok: true, durationSeconds: result.durationSeconds, capped: result.capped, engine: result.engine,
    });
  } catch (err) {
    console.error('[videoClip] previewVideo:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Progresso da geração da prévia (poll enquanto o vídeo está sendo composto).
async function previewVideoProgress(req, res) {
  try {
    const p = videoClipPreviewService.getPreviewProgress(req.tenantSchema, req.params.clipId);
    return res.status(200).json(p || { pct: 0, phase: null, idle: true });
  } catch (err) {
    return res.status(200).json({ pct: 0, phase: null, idle: true });
  }
}

// Streama o arquivo da prévia em vídeo (com range para o <video>).
async function previewVideoFile(req, res) {
  try {
    const filePath = await clipStorageService.previewFilePath(req.tenantSchema, req.params.clipId);
    if (!fs.existsSync(filePath)) return res.status(404).json({ message: 'Prévia ainda não gerada' });

    const stat = fs.statSync(filePath);
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store, must-revalidate'); // prévia sempre fresca após regenerar

    const { range } = req.headers;
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : stat.size - 1;
        if (Number.isFinite(start) && start < stat.size && end >= start) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          fs.createReadStream(filePath, { start, end }).pipe(res);
          return null;
        }
      }
    }
    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(filePath).pipe(res);
    return null;
  } catch (err) {
    console.error('[videoClip] previewVideoFile:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

// ───────────── Edição dinâmica da legenda (timeline por trecho) — Fase 19 ─────────────

// Diretor de IA: gera (e salva) o timeline com animação/energia variando por trecho.
async function sugerirEdicao(req, res) {
  try {
    if (!llmJson.hasConfiguredProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para a edição dinâmica.' });
    }
    const result = await captionDirectorService.generateCaptionPlan(req.models, req.params.clipId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] sugerirEdicao:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Salva o timeline editado pelo usuário (ou limpa, se plan vazio/null).
async function definirEdicao(req, res) {
  try {
    const result = await captionDirectorService.setCaptionPlan(req.models, req.params.clipId, req.body && req.body.plan);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] definirEdicao:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// ───────────── Produção em 1 clique (Fase 21) ─────────────

// Inicia a produção automática do vídeo (análise → recortes → estilo/edição/destaques/capa → aprova → render opcional).
async function autoProduzir(req, res) {
  try {
    if (!autoProduceService.hasProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para a produção automática.' });
    }
    const { count, render, rules } = req.body || {};
    const job = autoProduceService.start(req.models, req.tenantSchema, req.params.videoId, {
      count: Number(count) || undefined,
      render: render !== false,
      rules: rules && typeof rules === 'object' ? rules : undefined,
    });
    return res.status(202).json(job);
  } catch (err) {
    console.error('[videoClip] autoProduzir:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Status da produção automática (poll).
async function autoProduzirStatus(req, res) {
  try {
    const job = autoProduceService.getJob(req.tenantSchema, req.params.videoId);
    return res.status(200).json(autoProduceService.publicJob(job));
  } catch (err) {
    console.error('[videoClip] autoProduzirStatus:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// ───────────── Palavras de destaque (kinetic emphasis) — Fase 20 ─────────────

// Diretor de IA: escolhe palavras-chave, posiciona (âncora do sujeito) e anima por emoção.
async function sugerirDestaquesPalavras(req, res) {
  try {
    if (!llmJson.hasConfiguredProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para as palavras de destaque.' });
    }
    const result = await emphasisWordsService.generateEmphasis(req.models, req.params.clipId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] sugerirDestaquesPalavras:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Salva os itens de destaque editados pelo usuário (ou limpa, se vazio). `color` = cor única.
async function definirDestaquesPalavras(req, res) {
  try {
    const items = req.body && Array.isArray(req.body.items) ? req.body.items : [];
    const color = req.body && req.body.color;
    const result = await emphasisWordsService.setEmphasis(req.models, req.params.clipId, items, color);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] definirDestaquesPalavras:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Ênfase guiada pela VOZ: mede a energia do áudio por palavra e gera os destaques.
async function sugerirEnfaseVoz(req, res) {
  try {
    const result = await emphasisWordsService.generateFromVoice(req.models, req.params.clipId, {
      count: req.body && req.body.count,
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] sugerirEnfaseVoz:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Recalcula a âncora do sujeito (detecção de rosto/ombros) e reposiciona os itens.
async function recalcularAncora(req, res) {
  try {
    const result = await emphasisWordsService.refreshAnchor(req.models, req.params.clipId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] recalcularAncora:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// ───────────── Motion graphics (Remotion) — Fase 22 ─────────────

async function sugerirMotion(req, res) {
  try {
    if (!llmJson.hasConfiguredProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para o motion graphics.' });
    }
    const result = await motionGraphicsService.generateMotion(req.models, req.params.clipId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] sugerirMotion:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

async function definirMotion(req, res) {
  try {
    const elements = req.body && Array.isArray(req.body.elements) ? req.body.elements : [];
    const color = req.body && req.body.color;
    const result = await motionGraphicsService.setMotion(req.models, req.params.clipId, elements, color);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] definirMotion:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Detecta referências bíblicas na fala e cria cards de versículo (motion).
async function sugerirVersiculos(req, res) {
  try {
    if (!llmJson.hasConfiguredProvider()) {
      return res.status(400).json({ message: 'Nenhum provedor de IA configurado para detectar versículos.' });
    }
    const result = await verseCardService.generateVerseCards(req.models, req.params.clipId);
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] sugerirVersiculos:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// ───────────────────────── Capa do Reels (Fase 17) ─────────────────────────

// Sugere capas (frames do corte compostos no 9:16). Aceita plano não-salvo no body.
async function sugerirCapas(req, res) {
  try {
    const result = await videoClipCoverService.suggestCovers(req.models, req.params.clipId, {
      count: req.body && req.body.count,
      plan: req.body && req.body.plan,
    });
    return res.status(200).json(result);
  } catch (err) {
    console.error('[videoClip] sugerirCapas:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Define a capa a partir de um frame do corte (atSeconds).
async function definirCapaFrame(req, res) {
  try {
    const { atSeconds, plan } = req.body || {};
    const clip = await videoClipCoverService.setCoverFromFrame(req.models, req.tenantSchema, req.params.clipId, atSeconds, plan);
    return res.status(200).json({ id: clip.id, coverUpdatedAt: clip.coverUpdatedAt });
  } catch (err) {
    console.error('[videoClip] definirCapaFrame:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Define a capa a partir de um upload (multipart, campo "cover").
async function enviarCapa(req, res) {
  try {
    if (!req.file) return res.status(400).json({ message: 'Arquivo da capa não enviado' });
    const clip = await videoClipCoverService.setCoverFromUpload(req.models, req.tenantSchema, req.params.clipId, req.file.path);
    return res.status(200).json({ id: clip.id, coverUpdatedAt: clip.coverUpdatedAt });
  } catch (err) {
    if (req.file && req.file.path) { try { fs.unlinkSync(req.file.path); } catch (e) { /* ignora */ } }
    console.error('[videoClip] enviarCapa:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Streama a capa (JPG). Cache curto com base no coverUpdatedAt (evita imagem velha).
async function capaArquivo(req, res) {
  try {
    const clip = await req.models.VideoClip.findByPk(req.params.clipId, { attributes: ['id', 'coverPath'] });
    if (!clip || !clip.coverPath) return res.status(404).json({ message: 'Recorte sem capa' });
    if (!fs.existsSync(clip.coverPath)) return res.status(410).json({ message: 'Arquivo da capa foi removido' });
    res.setHeader('Content-Type', 'image/jpeg');
    res.setHeader('Cache-Control', 'private, max-age=0, must-revalidate');
    fs.createReadStream(clip.coverPath).pipe(res);
    return null;
  } catch (err) {
    console.error('[videoClip] capaArquivo:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

async function removerCapa(req, res) {
  try {
    await videoClipCoverService.removeCover(req.models, req.tenantSchema, req.params.clipId);
    return res.status(204).send();
  } catch (err) {
    return res.status(400).json({ message: err.message });
  }
}

// ───────────────────────── Render / Download (Fase 11) ─────────────────────────

// Enfileira o render do Reels (fila serial em background). Status vira 'rendering'.
async function renderizar(req, res) {
  try {
    await videoClipRenderService.requestRender(req.models, req.tenantSchema, req.params.clipId);
    return res.status(202).json({ id: req.params.clipId, status: 'rendering' });
  } catch (err) {
    console.error('[videoClip] renderizar:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Cancela o render (ativo ou na fila) e volta o recorte para 'approved' (para ajustar).
async function cancelarRender(req, res) {
  try {
    const clip = await videoClipRenderService.cancelRender(req.models, req.params.clipId);
    return res.status(200).json({ id: clip.id, status: clip.status });
  } catch (err) {
    console.error('[videoClip] cancelarRender:', err.message);
    return res.status(400).json({ message: err.message });
  }
}

// Baixa/streama o MP4 renderizado (com suporte a range para <video>).
async function baixarArquivo(req, res) {
  try {
    const clip = await req.models.VideoClip.findByPk(req.params.clipId);
    if (!clip) return res.status(404).json({ message: 'Recorte não encontrado' });
    if (!clip.filePath) return res.status(404).json({ message: 'Recorte ainda não foi renderizado' });
    if (!fs.existsSync(clip.filePath)) return res.status(410).json({ message: 'Arquivo do recorte foi removido do servidor' });

    const stat = fs.statSync(clip.filePath);
    const isDownload = req.query.download === '1' || req.query.download === 'true';
    const filename = `${(clip.title || 'reel').replace(/[^\w-]+/g, '_').slice(0, 60) || 'reel'}.mp4`;

    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    // no-store: após re-renderizar (mesmo arquivo/URL), o navegador SEMPRE pega os bytes novos.
    res.setHeader('Cache-Control', 'no-store, must-revalidate');
    res.setHeader('Content-Disposition', `${isDownload ? 'attachment' : 'inline'}; filename="${filename}"`);

    const { range } = req.headers;
    if (range) {
      const m = /bytes=(\d+)-(\d*)/.exec(range);
      if (m) {
        const start = Number(m[1]);
        const end = m[2] ? Number(m[2]) : stat.size - 1;
        if (Number.isFinite(start) && start < stat.size && end >= start) {
          res.status(206);
          res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
          res.setHeader('Content-Length', String(end - start + 1));
          fs.createReadStream(clip.filePath, { start, end }).pipe(res);
          return null;
        }
      }
    }

    res.setHeader('Content-Length', String(stat.size));
    fs.createReadStream(clip.filePath).pipe(res);
    return null;
  } catch (err) {
    console.error('[videoClip] baixarArquivo:', err.message);
    return res.status(500).json({ message: err.message });
  }
}

module.exports = {
  sugerir,
  criar,
  listar,
  listarTodos,
  buscar,
  transcript,
  corrigirTranscricao,
  solicitar,
  atualizar,
  aprovar,
  descartar,
  remover,
  exportarSrt,
  sugerirEstilo,
  sugerirDestaques,
  definirEstilo,
  previewFrames,
  previewVideo,
  previewVideoProgress,
  previewVideoFile,
  sourceFrame,
  sourceVideoFile,
  waveform,
  duplicar,
  detectSpeaker,
  sugerirCapas,
  definirCapaFrame,
  enviarCapa,
  capaArquivo,
  removerCapa,
  sugerirEdicao,
  definirEdicao,
  autoProduzir,
  autoProduzirStatus,
  sugerirDestaquesPalavras,
  definirDestaquesPalavras,
  sugerirEnfaseVoz,
  recalcularAncora,
  sugerirMotion,
  definirMotion,
  sugerirVersiculos,
  renderizar,
  cancelarRender,
  baixarArquivo,
};
