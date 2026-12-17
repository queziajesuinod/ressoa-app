# Ressoa Desktop — Replanejamento (Mac + Windows)

> Status: **proposta** · 2026-12-16 · substitui o roadmap web do README a partir da aprovação.

## 1. Por que sair da web

| Problema hoje (servidor) | Causa | Como o desktop resolve |
|---|---|---|
| YouTube bloqueia o `yt-dlp` ("confirme que não é um robô", 403, só 360p) | IP de datacenter + sem sessão real; `YTDLP_COOKIES_*` não funciona num servidor | Download roda **na máquina do usuário**: IP residencial + `--cookies-from-browser` do navegador onde ele já está logado |
| Prévia lenta (servidor renderiza frame/vídeo a cada ajuste) | `videoClipPreviewService` faz ffmpeg/Remotion no backend e manda base64/arquivo | Prévia **em tempo real** no próprio app (Remotion Player sobre o arquivo local) |
| Render serial, CPU do servidor saturada | Fila única de ffmpeg `libx264 -preset slow` + matting em torch | Render na máquina do usuário, com **encoder de hardware** (VideoToolbox / NVENC / QSV / AMF) |
| Upload/download de vídeos grandes | Mídia trafega navegador ⇄ servidor | Mídia **nunca sai do computador** (só áudio comprimido para transcrição, se for na nuvem) |
| Dependência de Python (OpenCV, RobustVideoMatting, faster-whisper) | Scripts `server/scripts/*.py` | Trocar por **ONNX Runtime** + **whisper.cpp** (binários nativos, sem Python) |

O "helper" que já existe (`/api/helper/youtube`, `HELPER_TOKENS`) é a prova do conceito: ele já baixa no PC residencial e sobe o áudio. O app desktop é a evolução desse helper para **o produto inteiro**.

## 2. Arquitetura proposta (híbrida: local-first + nuvem fina)

```
┌──────────────────────── Ressoa Desktop (Electron) ────────────────────────┐
│ Renderer (React 18 + MUI — reaproveita app/containers/Pages/Videos)       │
│   Editor v2 · Timeline multitrilha · Remotion Player (prévia WYSIWYG)     │
│                          ▲  IPC tipado (contextBridge)                    │
│ Main / Worker processes (Node)                                            │
│   packages/core  ← serviços movidos de server/services                    │
│     download (yt-dlp)  · ffmpeg/ffprobe · layout/ASS · Remotion render    │
│     reframe (ONNX)     · matting (ONNX) · whisper.cpp (opcional, local)   │
│   Fila de jobs com progresso/cancelamento · SQLite local (projetos)       │
│   Binários embarcados por plataforma: ffmpeg, ffprobe, yt-dlp(auto-update)│
└──────────────────────────────────┬────────────────────────────────────────┘
                                   │ HTTPS (JWT)
┌──────────────────────────────────▼────────────────────────────────────────┐
│ Ressoa Cloud (Express atual, enxuto)                                      │
│   Conta/login/contrato (schema control) · licença/plano                   │
│   Proxy de IA: Groq Whisper, Claude/Gemini (chaves NUNCA vão no app)       │
│   OAuth YouTube (publicar Shorts) · sync opcional de metadados/estilos    │
└───────────────────────────────────────────────────────────────────────────┘
```

### Decisões técnicas recomendadas

| Tema | Escolha | Motivo |
|---|---|---|
| Shell desktop | **Electron** (+ `electron-vite`, `electron-builder`) | Todo o código é Node + React; Remotion precisa de Node + Chromium — Electron já traz os dois. Tauri exigiria sidecar Node de qualquer jeito. |
| Banco local | **SQLite** (`better-sqlite3`) + Sequelize/Drizzle | Projetos, cortes, planos de estilo; mídia em `~/Ressoa/Projetos/<id>/` |
| Nuvem | Express atual, sem render/ffmpeg/yt-dlp | Mantém multi-tenant, auth, chaves de IA e OAuth do YouTube no servidor |
| Transcrição | Padrão: Groq via proxy (rápido, barato). Opcional: whisper.cpp local (Metal no Mac, Vulkan/CUDA no Windows) | Usuário escolhe "offline/privado" vs "rápido" |
| Face/reframe | YuNet ou MediaPipe Face (ONNX) via `onnxruntime-node` | Remove OpenCV/Python |
| Texto atrás do sujeito | RobustVideoMatting **ONNX** (CoreML/DirectML) | Remove torch; usa GPU nas duas plataformas |
| Encode | `h264_videotoolbox` (Mac), `h264_nvenc`/`h264_qsv`/`h264_amf` (Win), fallback `libx264` | Render 3–10× mais rápido |
| yt-dlp | Binário embarcado + **auto-update** semanal + `--cookies-from-browser` escolhido pelo usuário | YouTube muda com frequência; versão velha = bloqueio |

## 3. Melhorias de edição, legenda e cortes

### 3.1 Editor (o maior ganho)
- **Prévia em tempo real**: `@remotion/player` usando as mesmas composições de `server/remotion/*` → o que se vê é exatamente o que renderiza. Acaba o ciclo "gerar prévia → esperar".
- **Timeline multitrilha**: vídeo, legenda, palavras de ênfase, motion graphics, música/SFX; trim com alças, split (S), ripple delete, snap em início/fim de palavra, waveform, zoom.
- **Desfazer/refazer** ilimitado (histórico de comandos) e **atalhos** (J/K/L, I/O, espaço, ←/→ por frame).
- **Edição pelo texto**: apagar palavras na transcrição corta o vídeo; remover automaticamente silêncios e vícios ("é…", "né", "tipo") → jump cuts.
- **Corte multissegmento**: um recorte formado por vários trechos não contíguos (hoje é só `startSeconds/endSeconds`). Modelo: `segments: [{start, end}]`.
- **Formatos**: 9:16, 1:1, 4:5, 16:9 a partir do mesmo projeto.

### 3.2 Legendas
- Word-level já existe (Groq devolve `words`); adicionar **editor por palavra** (arrastar tempo, dividir/juntar, corrigir texto sem perder sincronia).
- **Templates de legenda** salvos (marca do cliente: fontes, cores, animação, posição) e aplicação em lote.
- Fontes locais do sistema + fontes do projeto; emojis automáticos opcionais.
- **Tradução** da legenda (pt → en/es) via LLM mantendo os tempos.
- Exportar SRT/VTT/ASS e queimar ou gerar arquivo separado.
- Área segura do Shorts/Reels/TikTok sobreposta na prévia (evita texto atrás da UI do app).

### 3.3 Cortes
- **Reframe dinâmico**: seguir o rosto ao longo do tempo (keyframes suavizados), não um crop fixo; troca automática de orador em podcast (diarização + detecção de quem fala).
- **Pontuação de potencial viral** por corte (gancho nos 3 s, payoff, contexto) — reaproveitar a lógica da skill `corte-viral`.
- Detecção de cenas e de "gancho" para sugerir o início do corte.
- **Lote**: aprovar N cortes → render em fila em segundo plano, com notificação do sistema.
- Publicação: YouTube Shorts (OAuth já existe) + exportar pasta; depois TikTok/Instagram.

## 4. Fases

| Fase | Entrega | Critério de pronto |
|---|---|---|
| **0 — Spike (1 sem.)** 🚧 | Electron abre a UI atual; baixa um vídeo do YouTube localmente com cookies do navegador, no Mac e no Windows; ffmpeg + Deno embarcados (yt-dlp exige runtime JS desde 2025.11) — ver [`desktop/`](../desktop/README.md) | Mesmo vídeo que falha no servidor baixa em 1080p nas duas plataformas |
| **1 — Núcleo local** | Monorepo (`apps/desktop`, `apps/cloud`, `packages/core`); serviços de vídeo movidos p/ `core`; IPC no lugar do HTTP para operações pesadas; SQLite; fila de jobs | Fluxo completo URL → transcrição → sugestão → render roda offline (exceto IA) |
| **2 — Ponte com a nuvem** | Login, proxy de IA, licença, OAuth do YouTube | Nenhuma chave de API dentro do app |
| **3 — Editor v2** | Remotion Player, timeline multitrilha, undo/redo, atalhos, edição pelo texto | Ajuste reflete na prévia em < 100 ms |
| **4 — Legendas v2** | Editor por palavra, templates, tradução, área segura, export | — |
| **5 — Cortes v2** | Reframe ONNX dinâmico, remoção de silêncio, multissegmento, score viral, lote, encoder de hardware; **Python removido** | Render de 60 s em < 1 min num Mac M1 |
| **6 — Distribuição** | Assinatura Apple (Developer ID + notarização) e Windows (Azure Trusted Signing ou certificado OV), auto-update, instaladores `.dmg`/`.exe`, crash report | Instala sem alerta de segurança e atualiza sozinho |
| **7 — Beta e migração** | Importar projetos da versão web; desligar render/yt-dlp do servidor | Usuários atuais migrados |

## 5. Riscos e pontos de atenção

- **Termos do YouTube**: baixar vídeos é sensível. Posicionar o produto para o **conteúdo do próprio usuário** (canal conectado via OAuth) e deixar isso claro na UI.
- **yt-dlp quebra com mudanças do YouTube** → auto-update obrigatório e fallback com mensagem clara ("atualize / faça login no navegador X").
- **Custos de assinatura**: Apple Developer US$ 99/ano; certificado Windows (Trusted Signing ~US$ 10/mês ou OV anual). Sem isso o Windows/macOS bloqueiam o instalador.
- **Tamanho do instalador**: Electron + ffmpeg + Chrome do Remotion + modelos ONNX ≈ 300–500 MB. Baixar modelos e o Chrome Headless sob demanda no primeiro uso.
- **Mac Intel vs Apple Silicon**: gerar builds `arm64` e `x64` (ou universal).
- **Front legado** (react-boilerplate, redux-saga, várias libs sem uso como google-maps/jspdf/trello): aproveitar a migração para enxugar dependências.

## 6. Decisões pendentes (do produto)

1. **Modelo de dados**: híbrido (recomendado: conta e IA na nuvem, mídia e projetos locais) ou 100% local/offline com chaves de IA do próprio usuário?
2. **Transcrição padrão**: Groq na nuvem (recomendado) ou whisper.cpp local?
3. **Web continua?** Manter uma versão web só para revisão/aprovação de cortes, ou desligar?
