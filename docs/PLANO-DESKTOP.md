# Ressoa Desktop — Replanejamento (Mac + Windows)

> Status: **aprovado em direção** · 2026-12-16 · Download, edição e render rodam **no computador do usuário**. A web **libera o acesso conforme o plano** e **fornece a IA por créditos**.

## 1. Por que sair da web

| Problema hoje (servidor) | Causa | Como o desktop resolve |
|---|---|---|
| YouTube bloqueia o `yt-dlp` ("confirme que não é um robô", 403, só 360p) | IP de datacenter + sem sessão real; `YTDLP_COOKIES_*` não funciona num servidor | Download roda **na máquina do usuário**: IP residencial, e cookies do navegador só se precisar (**Fase 0 provou: baixou sem cookies**) |
| Prévia lenta (servidor renderiza frame/vídeo a cada ajuste) | `videoClipPreviewService` faz ffmpeg/Remotion no backend e manda base64/arquivo | Prévia **em tempo real** no próprio app (Remotion Player sobre o arquivo local) |
| Render serial, CPU do servidor saturada | Fila única de ffmpeg `libx264 -preset slow` + matting em torch | Render na máquina do usuário, com **encoder de hardware** (VideoToolbox / NVENC / QSV / AMF) |
| Upload/download de vídeos grandes | Mídia trafega navegador ⇄ servidor | Mídia **nunca sai do computador** |
| Servidor caro e pesado (ffmpeg, Remotion, Python, Postgres por tenant) | Todo o processamento é no backend | O servidor encolhe para **acesso, créditos e repasse da IA**: sem vídeo, cabe numa máquina pequena |
| Dependência de Python (OpenCV, RobustVideoMatting, faster-whisper) | Scripts `server/scripts/*.py` | Trocar por **ONNX Runtime** + **whisper.cpp** (binários nativos, sem Python) |

## 2. Arquitetura: mídia local + web para acesso e IA

```
┌──────────────────────── Ressoa Desktop (Electron) ────────────────────────┐
│ Renderer (React 18 — reaproveita telas de app/containers/Pages/Videos)    │
│   Ativação · Biblioteca · Editor v2 · Timeline · Remotion Player · Saldo  │
│                          ▲  IPC tipado (contextBridge)                    │
│ Main / Worker processes (Node)                                            │
│   desktop/core  ← serviços movidos de server/services                     │
│     download (yt-dlp) · ffmpeg/ffprobe · layout/ASS · Remotion render     │
│     transcrição local (whisper.cpp, grátis) · reframe/matting (ONNX)      │
│     cliente de IA: pede ao servidor e mostra o custo em créditos          │
│   Fila de jobs · SQLite local (projetos, vídeos, cortes, estilos)         │
│   Cofre do sistema (safeStorage): licença                                 │
│   Binários: ffmpeg, Deno, yt-dlp (auto-update), whisper.cpp               │
└──────────────────────────────────┬────────────────────────────────────────┘
                                   │ HTTPS — ativação, licença e pedidos de IA
┌──────────────────────────────────▼────────────────────────────────────────┐
│ Ressoa Nuvem (Express atual, reduzido)                                    │
│   Webhook do Mercado Pago → cria/renova/cancela token, soma créditos      │
│   Ativação do token · licença assinada (Ed25519) com os limites do plano  │
│   Proxy de IA: Groq Whisper, Claude, Gemini, xAI (chaves só aqui)         │
│   Carteira de créditos: reserva → cobra o custo real → devolve a sobra    │
│   Painel admin web: tokens, planos, limites, créditos, computadores       │
│   Recebe só áudio comprimido e texto para a IA. Nunca o vídeo.            │
└───────────────────────────────────────────────────────────────────────────┘
```

### Como a liberação de acesso funciona (token de acesso)

**Compra**
1. A pessoa compra um **plano** (ex.: mensal ou anual) na página de vendas, pelo gateway de pagamento.
2. O gateway avisa o servidor (webhook) que o pagamento foi aprovado. O servidor cria um **token de acesso** ligado a esse plano, com data de vencimento, e envia por e-mail (ex.: `RSSA-7K2M-Q9XD-4HPT`).

**Ativação no app**
3. No primeiro uso, o Ressoa Desktop mostra só a tela **"Ativar Ressoa"**. A pessoa cola o token.
4. O servidor confere: o token existe, o plano está em dia e ainda cabe mais um computador. Se sim, devolve uma **licença assinada** (Ed25519): plano, ID do computador e validade curta (ex.: 7 dias, nunca além do vencimento do plano).
5. O app guarda a licença no cofre do sistema e confere a assinatura **offline**, com a chave pública embutida. Ninguém consegue fabricar uma licença: só o servidor tem a chave privada.

**Uso e renovação**
6. Com internet, o app renova a licença sozinho (ao abrir e a cada poucas horas).
7. Sem internet, continua funcionando até a licença vencer (**período de tolerância**).
8. **Renovou o plano** → o gateway avisa, o servidor estende o vencimento do mesmo token; a pessoa não precisa fazer nada.
9. **Plano venceu, foi cancelado ou teve reembolso/chargeback** → o servidor para de renovar e o app volta para a tela de ativação quando a licença vencer.
10. No painel admin dá para **liberar, bloquear, estender** um token e **liberar um computador** (quando a pessoa troca de máquina).

### Planos e limites

Cada plano define seus limites; os valores ficam numa tabela no servidor e podem mudar sem nova versão do app. Exemplo (nomes e preços a definir):

| Plano | Computadores | Contas de publicação | Créditos de IA por ciclo |
|---|---|---|---|
| Básico | 1 | 1 | a definir |
| Pro | 2 | 3 | a definir |
| Agência | 3 | 5 | a definir |

- **Computadores**: conferido na ativação do token. Passou do limite → a pessoa escolhe qual computador desativar (ou pede no suporte).
- **Contas de publicação**: conferido quando a publicação existir (§7). O servidor guarda só o **ID** de cada conta conectada, nunca os tokens dela.
- **Trocar de plano**: os limites novos valem na próxima renovação da licença (em até algumas horas).

### Créditos de IA

> **Rascunho** — a forma de trabalhar com créditos será definida depois. Já decidido: cada plano traz créditos, o uso desconta, acabou compra avulso, créditos do plano zeram a cada ciclo.

Tudo que usa IA paga **gasta créditos**. Edição, download e render **não gastam** (rodam no computador).

| Gasta créditos (modelo de linguagem na nuvem) | Serviço atual | Não gasta (roda no computador) |
|---|---|---|
| Resumo do vídeo | `videoSummaryService` | Transcrição local (whisper.cpp) |
| Capítulos e ganchos (análise) | `videoInsightsService` | Legenda a partir da transcrição |
| Sugestão de cortes | `videoClipSuggestionService` | Corte manual, trim, timeline |
| Diretor de arte (estilo do corte) | `videoClipStyleService` | Enquadramento no rosto (ONNX) |
| Diretor de legenda (animação por trecho) | `captionDirectorService` | Texto atrás da pessoa (ONNX) |
| Palavras de destaque | `emphasisWordsService` | Remoção de silêncios |
| Motion graphics sugeridos | `motionGraphicsService` | Render e exportação |
| Cards de versículo | `verseCardService` | Download do YouTube |
| Produção em 1 clique (junta tudo acima) | `autoProduceService` | |
| Tradução de legenda | (nova) | |
| Transcrição na nuvem (opção rápida) | `transcription/` (Groq) | |

- **Por que a IA passa pelo servidor**: crédito só funciona se quem controla o saldo for o servidor. As chaves da Groq/Claude/Gemini/xAI ficam só lá; o app nunca as vê. Não dá para controlar crédito no próprio app, porque um app local pode ser adulterado.
- **Unidade**: 1 crédito = um valor fixo de custo de IA (ex.: R$ 0,01). Cada ação tem preço conhecido antes: transcrição por minuto de áudio; textos por tamanho. O app mostra **"isto vai custar ~X créditos"** antes de rodar.
- **Cobrança justa**: o servidor **reserva** o valor estimado, chama a IA, **cobra o custo real** (pelos tokens/minutos que o provedor informou) e **devolve a sobra**. Se a IA falhar, devolve tudo.
- **Extrato**: cada movimento vira uma linha que não se apaga (entrada do plano, compra avulsa, uso, estorno). O usuário vê o extrato no app; o admin vê no painel.
- **Créditos do plano** entram a cada ciclo pago e **zeram no fim do ciclo**: o que sobrar não passa para o próximo (vira uma linha "expirado" no extrato). **Créditos avulsos** são comprados à parte (pacotes via Mercado Pago, pagamento único com Pix/cartão/boleto) e **não zeram** com o ciclo.
- **Plano anual**: os créditos entram **mês a mês** (1/12 do total por mês), não tudo de uma vez, para o "zerar no fim do ciclo" valer igual para todos.
- **Ordem de uso**: primeiro os créditos do plano, depois os avulsos.
- **Acabou o saldo**: as funções de IA mostram "Saldo insuficiente — comprar créditos"; editar, baixar e renderizar continuam funcionando.
- **Transcrição local grátis**: o app pode transcrever no próprio computador com whisper.cpp, sem gastar créditos (mais lento em PC sem placa de vídeo). A nuvem fica como opção rápida, pagando créditos.
- **Margem**: o preço do crédito precisa cobrir o custo dos provedores com margem. O painel mostra custo real × créditos cobrados por mês.

### Pagamento com Mercado Pago

Três coisas à venda: **assinatura** e **período** (geram ou estendem o token e somam os créditos do plano) e **pacote de créditos avulsos**:

| Forma | API do Mercado Pago | Meios | Como o token se comporta |
|---|---|---|---|
| **Assinatura recorrente** (ex.: mensal) | Assinaturas com plano (`preapproval_plan` + `preapproval`) | Cartão de crédito | Cada cobrança aprovada estende o vencimento; cancelamento ou cobrança recusada para a renovação |
| **Pagamento único por período** (ex.: anual, ou mensal no Pix) | Checkout Pro (preferência de pagamento) | Pix, cartão, boleto | Pagamento aprovado libera N dias; para continuar, a pessoa paga de novo (o app avisa antes de vencer) |
| **Pacote de créditos avulsos** | Checkout Pro (preferência de pagamento) | Pix, cartão, boleto | Não mexe no vencimento; soma créditos ao saldo. Só para quem tem token ativo |

Pix recorrente automático dentro das Assinaturas do Mercado Pago **não está confirmado** na documentação; por isso o Pix entra como pagamento único. Rever quando o Mercado Pago confirmar.

**Webhook (servidor)**
- Tópicos usados: `subscription_preapproval` (assinatura criada, pausada, cancelada), `subscription_authorized_payment` (cada cobrança da assinatura) e `payment` (pagamentos do Checkout Pro, reembolsos e chargebacks).
- A notificação só traz o tipo e o ID: o servidor **busca o recurso na API** do Mercado Pago antes de agir, e nunca confia no corpo recebido.
- Validar o cabeçalho `x-signature` (HMAC-SHA256 com a chave secreta do painel de Webhooks; manifesto com `data.id`, `x-request-id` e `ts`) e recusar timestamps antigos.
- **Idempotência**: guardar o ID de cada evento processado; a mesma notificação pode chegar mais de uma vez.
- Vincular pagamento ↔ token pelo `external_reference` (ID interno do pedido), nunca pelo e-mail.
- Credenciais (`MP_ACCESS_TOKEN`, `MP_WEBHOOK_SECRET`) só em variáveis de ambiente do servidor; testar tudo antes com as credenciais de teste e usuários de teste do Mercado Pago.

### Decisões técnicas

| Tema | Escolha | Motivo |
|---|---|---|
| Shell desktop | **Electron** (+ `electron-builder`) | Todo o código é Node + React; Remotion precisa de Node + Chromium — Electron já traz os dois. |
| Banco local | **SQLite** (`better-sqlite3`) | Projetos, vídeos, transcrições, cortes, estilos; mídia em `Vídeos/Ressoa/Projetos/<id>/` |
| Servidor | Express atual **reduzido**: schema `control` com planos (limites), tokens, ativações, eventos de pagamento, extrato de créditos; proxy de IA reaproveitando `transcription/` e `llmJsonService`; login só para o painel admin | Sai: render, yt-dlp, Remotion, Python, schemas por tenant de vídeo |
| Token de acesso | Chave aleatória legível (`RSSA-XXXX-XXXX-XXXX`), guardada no banco **só como hash**; ligada a plano, vencimento e limites | Vazamento do banco não expõe tokens válidos; fácil de digitar e de mandar por e-mail |
| Licença | Assinada com **Ed25519**, validade curta, presa ao ID do computador, com os limites do plano | Verificação offline; bloqueio efetivo sem depender de o app estar online |
| Créditos | Saldo calculado a partir de um **extrato só de inclusão** (ledger); reserva com transação no Postgres (`SELECT … FOR UPDATE`) | Dois pedidos ao mesmo tempo não gastam o mesmo saldo; tudo auditável |
| Pedidos de IA | Autenticados pela licença do computador; limite de pedidos por minuto e de tamanho por pedido | Evita abuso e conta inesperada nos provedores |
| Pagamento | **Mercado Pago** (ver "Pagamento com Mercado Pago" abaixo); webhook com assinatura verificada e idempotente | Renovação e cancelamento automáticos, sem trabalho manual |
| Transcrição | **Nuvem** (Groq Whisper via servidor, gasta créditos) ou **local** (whisper.cpp com Metal no Mac, Vulkan/CUDA no Windows, grátis) | O usuário escolhe entre rápido e grátis; os dois devolvem tempo por palavra |
| IA de texto (resumo, sugestão de cortes, palavras de ênfase, tradução) | **Via servidor**, gasta créditos; cadeia de provedores do `llmJsonService` (Claude, Gemini, Groq, xAI) | Mesma qualidade de hoje; custo controlado pelo saldo |
| Chaves de API das IAs | Só em variáveis de ambiente do servidor | O app nunca as recebe |
| Face/reframe | YuNet ou MediaPipe Face (ONNX) via `onnxruntime-node` | Remove OpenCV/Python |
| Texto atrás do sujeito | RobustVideoMatting **ONNX** (CoreML/DirectML) | Remove torch; usa GPU nas duas plataformas |
| Encode | `h264_videotoolbox` (Mac), `h264_nvenc`/`h264_qsv`/`h264_amf` (Win), fallback `libx264` | Render 3–10× mais rápido |
| yt-dlp | Baixado em runtime com SHA-256 + auto-update semanal; cookies do navegador opcionais | YouTube muda com frequência; versão velha = bloqueio |
| Lista de vídeos do canal | `yt-dlp --flat-playlist` no lugar da YouTube Data API (`channelSyncService`) | Dispensa OAuth e cota da API |

## 3. Edição: ReaCut como base + cortes automáticos por tipo de vídeo

### 3.0 Base do editor: ReaCut (proposta, 2026-12-16)

[ReaCut](https://github.com/Xiangyu-CAS/ReaCut) é um editor de vídeo desktop de código aberto (alternativa ao CapCut), **licença MIT** (uso comercial permitido; manter o aviso de copyright e o `THIRD_PARTY_NOTICES.md`).

| O que o ReaCut já traz | Observação |
|---|---|
| Electron + React 19 + TypeScript + Zustand + Vite; FFmpeg/FFprobe em processo separado | Mesma base técnica do Ressoa Desktop |
| Timeline multitrilha, cortar/aparar/dividir, transições, efeitos, keyframes com curvas, velocidade/curvas, desfazer/refazer | Cobre quase toda a antiga "Fase Editor v2" |
| Faixa de legendas, edição em lote, dividir/juntar, animação de entrada/saída, SRT | Base da "Legendas v2" |
| **Vários timelines num projeto** com biblioteca de mídia compartilhada; exporta cada timeline | Encaixe perfeito: **1 timeline = 1 corte** |
| Projeto `.reacut` = JSON validado (`version: 1`, tempo em segundos), gravação atômica e recuperação | Nosso gerador escreve esse JSON |
| Exportação MP4/MOV H.264/AAC com progresso/cancelamento | — |

Limites do ReaCut hoje: estágio inicial (v0.9), **Windows em "preview"**, transcrição local só em Mac Apple Silicon (usaremos a nossa), interface em chinês/inglês/turco (falta **pt-BR**), agente de IA via Codex/ChatGPT (será trocado pela IA do Ressoa com créditos).

**Estratégia recomendada: fork.** O ReaCut vira o app Ressoa Desktop; o que já fizemos (download com yt-dlp, licença por token) migra para o processo principal dele, e as telas novas (Ativar, Novo projeto) viram telas React dentro dele. Alternativas descartadas: abrir o ReaCut como app separado (dois instaladores, editor sem licença) ou copiar trechos (perde as atualizações do projeto original).

### 3.0.1 Fluxo de cortes automáticos

1. **Novo projeto** → colar o link do YouTube (ou escolher um arquivo).
2. Antes de baixar, a pessoa escolhe:
   - **Tipo do vídeo**: Podcast, Palestra, Culto ou Aula → define o estilo de edição.
   - **Quantidade de cortes** (ex.: 3, 5, 8, 10 ou outro número).
3. O app baixa, transcreve (com tempo por palavra) e a IA escolhe **exatamente N trechos** usando as regras do tipo (reaproveita `videoClipSuggestionService`, que já aceita `count`).
4. O gerador monta **um projeto `.reacut`**: o vídeo baixado na biblioteca e **um timeline por corte** (9:16), já com enquadramento, legenda animada e elementos do estilo do tipo.
5. O editor (ReaCut) abre o projeto: a pessoa revisa, ajusta e exporta cada corte.

**Regras de todos os tipos (2026-12-17):** corte de **35 s a no máximo 1 minuto** (ferramenta de Reels); **nunca** trechos de música/cantoria (a IA vê "[MÚSICA]" e o servidor descarta cortes sobre música); o projeto traz também um timeline com o **vídeo completo já transcrito/legendado** para cortes manuais (até 9.000 blocos de legenda; vídeos muito longos usam blocos maiores para caber no limite de 10.000 clipes do editor). A origem pode ser link do YouTube, vídeo do computador ou vídeo já no projeto.

**Antes de transcrever (2026-12-17):** o app separa **fala** de **louvor cantado** pelo áudio, no próprio PC, e transcreve **só a fala** (economiza créditos). Hoje é uma regra simples (pausas e variação de volume; testada num culto real de 2 h: louvor inicial, pregação e louvor final separados corretamente, análise em ~4 s); **depois trocar por IA de áudio local (YAMNet/ONNX)**. A IA de texto marca **vídeos informativos/avisos/ofertas** e eles saem dos cortes e do "momento de fala". O timeline do vídeo completo traz só os momentos de fala, emendados e legendados.

**Seleção no método corte-viral (decisão 2026-12-17):** `server/desktop/viralSelector.js`. A IA lê a transcrição (frases com tempo, marcadas com » para sinais fortes e ⚠ para frases que dependem do que veio antes) e, para cada momento, responde gancho → desenvolvimento → fechamento, perfil narrativo, notas 0–10 e reprovações. O script aplica os portões (qualquer reprovação, fidelidade < 7 ou nota crítica < 5 elimina — média alta não salva), ranqueia (pesos do corte-viral §5.6 com penalidade pelo menor score crítico), encaixa as bordas no início da frase do gancho e no fim da frase do fechamento (35–60 s) e remove sobreposições. A quantidade pedida é TETO, não meta: nunca entra corte fraco para completar. O seletor genérico do app web (`videoClipSuggestionService`) não mudou.

**Corte montado (decisão 2026-12-17):** o corte não precisa mais ser um trecho contínuo. Como no clip-builder do corte-viral, a IA devolve `segments` (1 a 6 trechos reais na ordem em que tocam, com papel: gancho, contexto, desenvolvimento, prova, virada, payoff) — pode abrir com o highlight que vem depois no vídeo, voltar ao contexto mínimo e pular enrolação, repetição e desvio. `server/desktop/cutMontage.js` confere e encaixa cada trecho nas frases: emenda trechos seguidos, recusa trecho repetido, picote (< 2 s), trechos a mais de 10 min um do outro (contextos diferentes) e soma fora de 35–60 s (passou de 60: tira frases do trecho do meio mais longo, nunca do fechamento). Música e avisos são medidos em todos os trechos; "Mais cortes" não reusa nenhum trecho, mas os intervalos pulados continuam livres. No app, cada trecho vira um clipe de vídeo em sequência no timeline do corte, com a legenda dele; "Legendar" refaz trecho a trecho. Um trecho só = corte contínuo, como antes.

**Qualidade da análise (2026-12-17, medido num culto de 2 h 15):** (1) a transcrição local quase não tem pontuação e as palavras vêm sem pausa: as "frases" que a IA lia tinham até 40 palavras (100 delas passavam de 20 s; uma, 4,5 min). Agora a IA lê frases curtas (`editor/electron/ressoa/cuts/phrases.ts`: até 14 palavras/7 s, quebra em ponto, vírgula, pausa e antes de conectivo) — 508 blocos viraram 1.232 frases (mediana 4,8 s). (2) Seletor de cortes pede Claude primeiro (`CUTS_AI_PROVIDERS`, padrão claude,gemini,groq): Gemini sem raciocínio devolveu 1 corte fraco; Claude, 4 montagens boas. O Groq grátis não aceita 2 h (limite de 8.000 tokens/min). (3) `llmJsonService`: Claude às vezes manda o campo do tool-use como texto com o JSON dentro — agora é decodificado (antes virava "0 cortes"); Gemini 503/429 tenta de novo (2 s, 5 s); o detector de avisos passou a dizer o formato json (Groq/Gemini não sabiam). (4) Trecho de enchimento < 3 s no meio da montagem cai; gancho/fechamento curto reprova. Prompt pede gancho em frase completa, sem começar em repetição nem terminar pendurado.

**Três passadas, como no corte-viral (2026-12-17):** (1) `server/desktop/contextMap.js` — context-mapper: a IA lê o vídeo inteiro e devolve as partes (história, ensino, leitura, exortação, aviso…), assunto, resumo e setups/payoffs literais; sem escolher nada (falha não derruba: segue sem mapa). (2) `viralSelector` — clip-hunter com o mapa no prompt (não cortar história pela metade, achar o payoff minutos depois, gancho é o 1º trecho, nada de fala para a equipe técnica como "põe a imagem"). Com palavras, o rascunho pode ter até 120 s. (3) `server/desktop/clipRefiner.js` — clip-builder: para cada corte, a IA vê só as palavras com tempo (tempo|palavra) ao redor dos trechos e acerta entrada e saída palavra a palavra, partindo trechos para tirar enchimento; o servidor casa os tempos com palavras reais, recusa palavra fora das janelas e sobreposição, reduz para 60 s tirando palavras do trecho do meio mais longo (nunca do fechamento), tira conectivo pendurado no fim ("…desistir mas") e, se algo falhar, o corte fica como estava. O app manda `words` junto (limite do corpo 8 MB; tempo de espera 6 min). Medido no culto de 2 h 15: ~80 s e 5 cortes de 40–60 s com bordas em palavra.

**Emendas só em pausa real (2026-12-17):** a emenda seca cortava palavra/frase no meio: o whisper local cola as palavras (sem vão) e marca o fim na vogal. Agora, como na fabrica (ideia, não código): `src/ressoa/cuts/pauses.ts` lê o volume a cada 10 ms (a mesma leitura serve à separação fala × canto, agrupada em 50 ms) e acha as pausas com limiar LOCAL (p10 + 30% até o p90 da vizinhança de 30 s, e pelo menos 12 dB abaixo da voz). Cada pausa marca `pause` na palavra cujo fim está mais perto do COMEÇO do silêncio (o whisper põe "o"/"e" antes da pausa que vem depois deles). Culto de 2 h 15: áudio lido em 4 s, 3.792 pausas. As frases para a IA quebram nas pausas (sem parar em artigo/conectivo); o refino vê ‖ nas palavras e o servidor só aceita trecho começando depois de pausa/ponto e terminando em pausa/ponto sem conectivo pendurado (`alignToPauses`: completa a frase até 3 s para frente, volta até 3 s no começo, nunca invade o trecho vizinho); reduzir para 60 s também só corta em pausa. No app, cada borda encosta no silêncio de verdade (`snapToSilence`: começa 0,1 s antes da voz, termina 0,15 s depois — o "s" final soa), com até 2,5 s de tolerância sobre 1 min. As pausas ficam guardadas no vídeo (`pauses`); vídeo antigo mede no 1º "Mais cortes".

**Movimento da legenda (2026-12-17, ideias estudadas na fabrica — princípio, não código):** `engine.ts` ganhou: entrada **mola** (escala, altura e opacidade juntas, amostras de uma mola amortecida que passa ~13% do ponto e assenta); **palavras escalonadas** no bloco inteiro (`animation.stagger`, 2 quadros; nunca depois de a palavra ser falada); saída **rápida** (`exit: "rapida"`: metade da entrada, só com ≥ 0,12 s de respiro antes do próximo bloco — sem piscar); **força pelo volume** (`followVolume`: amplitude 0,7–1,3 pelo `energy` da palavra); **ritmo pela fala** (`paceToSpeech`, padrão ligado: acima de 150 palavras/min a entrada encurta até 55%); **destaque respira** (`vfx.breathe`: pulsa 1→1,035 a cada 0,35 s entre a entrada e a saída). O volume por palavra (`energy` 0–1: voz normal do trecho = 0,5, +10 dB = 1) sai da mesma leitura de 10 ms das pausas (`wordEnergy`), guardado nas palavras; vídeo antigo mede ao abrir a legenda. Culto de 2 h 15: mediana 0,44; "ministério"/"história" (ênfase) ~0,9; confissão baixinha ~0,15. Modelos nossos atualizados: Contorno, Gigante e Comédia (mola + escalonado + saída rápida + volume), Pregação (saída rápida + volume + destaque respira), Editorial (escalonado). Os campos novos são opcionais: modelos salvos antes continuam iguais. Estúdio de legenda ganhou os controles; o estudo de referências (IA) pode devolver mola/rápida/escalonado/volume. Fica para depois: legenda que foge da boca (precisa de rosto).

**Emendas escondidas (2026-12-17, ideia do "corte suave" da fabrica, sem o interpolador):** `src/ressoa/cuts/joins.ts` — em cada emenda do corte montado (trecho colado em outro de outro lugar do vídeo) o trecho que entra começa um pouco mais fechado (1,06–1,12, nunca igual à emenda anterior) e assenta devagar em ~1,8 s, alternando abrir/aproximar (lê como troca de câmera, sem chicote); o som ganha fade de 20 ms dos dois lados (sem estalo; as bordas já caem em pausas). Vale no corte recém-montado e na Edição (`video.hideJoins`, padrão ligado; com o zoom da Edição ligado só o som, porque o zoom já troca o enquadramento em cada trecho). **Aplicar legenda/edição:** a mensagem e o botão agora ficam numa barra presa no fim do painel (antes ficavam lá embaixo, fora da vista) e o resultado/erro também sai no aviso do app; em desenvolvimento, erros da tela vão para o log do processo principal. **Legenda longe do rosto:** o FaceDetector do Chromium não existe no Electron (testado); feito com MediaPipe (abaixo).

**Legenda longe do rosto (2026-12-17):** `@mediapipe/tasks-vision` 1.4.0 (Apache 2.0, WebAssembly no pacote) + modelo `public/ressoa-models/blaze_face_short_range.tflite` (229.746 bytes, Apache 2.0, origem e sha256 em LICENCA.md). Tudo no computador. No "Aplicar" da legenda, para cada corte: `faceSampleTimes` escolhe ~10 instantes espalhados pelos trechos; o processo principal tira quadros pequenos com o ffmpeg (`ressoa:face-frames`, só vídeo autorizado, até 40) RECORTADOS no que aparece no 9:16 (`visibleSourceRect`) — o modelo é de rosto perto: no quadro 16:9 inteiro o pregador não é achado (medido 0 de 3), recortado é (3 de 3, confiança 0,59–0,83, ~10 ms por quadro). O maior rosto de cada quadro vira faixa na tela (`faceZoneOnCanvas`: p15–p85 das caixas + 18% de folga para a boca e o zoom; exige rosto em ≥ 40% dos quadros) e o bloco de legenda que encostaria nela vai para baixo (ou para cima) do rosto (`avoidFaceTop`), o mais perto da altura do modelo. Opção do modelo `avoidFace` (padrão ligado: "A legenda sai de cima do rosto de quem fala"). CSP de produção ganhou `'wasm-unsafe-eval'` (só compilar WebAssembly; eval de JS continua proibido). Falhou a detecção? A legenda só não desvia.

**"Já tenho o corte": só legenda e edição (2026-12-17):** dois caminhos para um vídeo que já está cortado, sem pedir cortes à IA. (1) Etapa **Vídeo**: nova escolha "O que fazer" — **Gerar cortes** ou **Já é um corte: só legenda e edição** (vale para YouTube, arquivo do computador e vídeo do projeto). O segundo chama `ressoa:transcribe`: transcreve o vídeo INTEIRO (no computador ou na nuvem; sem separar canto, porque num corte curto a regra de 30 s de fala descartaria tudo), mede pausas e volume por palavra e guarda a transcrição como qualquer vídeo (Legenda, "Refazer legenda", "Mais cortes" e o volume da legenda funcionam). O app cria um projeto 9:16 com UM timeline — o vídeo inteiro preenchendo a tela e a legenda simples (`buildSingleCutProject`, sem "Vídeo completo") — e já abre a etapa Legenda. (2) Vídeo importado pela **Mídia** e posto no timeline: na Legenda/Edição, em vez de "ainda não foi transcrito", aparece **Transcrever este vídeo** (no computador ou na nuvem, com progresso e cancelar); ao terminar, a legenda simples entra nos trechos do timeline e a transcrição recarrega (se o projeto não for 9:16, o aviso lembra de ajustar o formato). "Gerar cortes" passou a usar a mesma medição de áudio (`measureAudio`).

**Edição com níveis medidos (2026-12-17, ideias do mixa/som da fabrica — princípio, não código):** `src/ressoa/edit/levels.ts` — no "Aplicar" da Edição, a voz de cada corte é medida (ebur128, a mesma análise do "normalizar volume" do editor) e levada a −16 LUFS (cortes emendados não mudam de nível) e a trilha a 13 dB abaixo da voz (−29 LUFS; o controle de volume 0,5 é a referência). A trilha passou a SUBIR NOS RESPIROS: o ducking pelas palavras virava um bloco só (o whisper local cola as palavras), agora as pausas reais ≥ 0,45 s abrem a música (`openBreaths`, pausas do vídeo levadas ao timeline por `timelineSilences`; a transcrição carregada traz `pauses`). Sons calibrados pela MEDIDA: o banco ia de −28,4 (clique) a −11,0 LUFS (subida) — 17 dB —; cada som ganha `audioGainDb` para impacto/transição a −21 e detalhe a −24 (5 e 8 dB abaixo da voz), e o volume da aba Sons vale por cima.

**Legenda no tempo da fala (2026-12-17):** medido no corte do Mar Morto exportado: o whisper local põe palavras DENTRO das pausas ("Israel ‖ existe algo" com "existe algo" no silêncio) e termina a palavra 0,19 s depois da voz (mediana; no culto de 2 h 15, p90 de 0,9 s) — a legenda não acompanhava a fala. `alignWordsToSpeech` (pauses.ts) usa as pausas reais (≥ 0,2 s) para dividir a fala em trechos com voz e encaixa as palavras de cada trecho nele (mesma ordem e proporção; trecho curto demais junta com o próximo). Resultado: mediana 0 e p10–p90 dentro de ±0,13 s no culto inteiro. Vale na transcrição nova (cortes e "já é um corte") e, uma vez, nas transcrições já guardadas ao abrir (`aligned: true`), levando junto as chaves das edições da legenda (`remapEditKeys`). Legendas já aplicadas nos projetos só mudam ao aplicar de novo. **Antecipação da legenda estilizada:** a legenda simples ficava no tempo, a estilizada parecia atrasada — a entrada (aparecer, crescer, assentar) começava NA palavra e só ficava legível depois da fala. Como na fabrica (bloco 0,10 s antes da 1ª palavra; palavra revelada 0,05 s antes), `captionLead` antecipa cada bloco/palavra pelo tempo que a entrada leva para ficar legível: 0,05 s + fração da entrada (mola 35%, pop 50%, fade/desfoque/sobe 60%), no máximo 0,2 s; blocos nunca se sobrepõem.

**Relegendar e Retranscrever (2026-12-17):** na etapa Legenda, além de "Refazer legenda simples": **Relegendar todos os cortes** reaplica o estilo em uso (com os tempos já alinhados) num clique; **Retranscrever** abre o painel de transcrição (computador ou nuvem) e, ao terminar, relegenda todos os cortes. Vídeo com mais de 10 min separa fala de canto antes de transcrever (como "Gerar cortes"). Os momentos de fala e os cortes já sugeridos ficam; as edições da legenda vão para a palavra igual mais perto no tempo da transcrição nova (`carryEdits`; sem par, para a mais perto até 0,3 s). O App ganhou `applyCaptionStyle` (estúdio, Relegendar e Retranscrever usam o mesmo caminho). Servidor de TESTE: a transcrição "na nuvem" lá é simulada — agora recusa com aviso, para não trocar o texto real por palavras falsas.

**Tempo MEDIDO de cada palavra (DTW) e nomes próprios (2026-12-17):** o alinhamento pelas pausas acertava as bordas das frases, mas dentro da frase o whisper local só ESTIMA o tempo (reparte pelo tamanho das palavras — "A" de 0,03 s, "A gente" dentro do silêncio de abertura). O transcritor local agora roda com DTW (`-dtw large.v3.turbo -nfa -ojf`; ~10 s a mais em 86 s de vídeo) e `parseWhisperJson` usa o tempo medido do 1º token de cada palavra (`measured`); o alinhamento (`measuredStarts`) separa as frases pela pausa usando onde as palavras COMEÇAM e corrige o silêncio de abertura e de fechamento. Medido no corte "não foram dois minutos": bordas das pausas com mediana 0,00 (p90 do fim 0,18 s) e as palavras dentro da frase na posição medida. Transcrições antigas melhoram com "Retranscrever" (no computador). **Nomes próprios:** `properNouns.ts` — palavra que o whisper escreveu com maiúscula no meio da frase vira nome no vídeo todo, mais uma lista de nomes bíblicos e lugares (sem palavras comuns ambíguas, como "atos" e "números") e nomes compostos ("Mar Morto", "Espírito Santo", "Mar da Galileia"), mais as correções escritas com maiúscula; valem na legenda estilizada (inclusive nos estilos em minúsculas) e na simples.

**Fase 7 — layout, opções de legenda da fabrica e overlays de transição (2026-12-17):**
- **Layout:** a coluna da esquerda rola inteira (`.ressoa-left__main > * { flex-shrink: 0 }`): antes o painel "Retranscrever" era espremido e o texto vazava por cima da Legenda. "Retranscrever" virou um cartão; a barra de ferramentas da Legenda tem divisória. Coluna larga (container query ≥ 640 px): prévia fixa à esquerda e os grupos de opções em 2 colunas (3 a partir de 1120 px).
- **Legenda (ideias estudadas na fabrica, código nosso):** palavra FALADA com cor e/ou caixa própria ("só a atual" ou "acende e fica"); caixa atrás das palavras com cantos arredondados (`TextStyle.backgroundRadius`, palavras vizinhas encostam e viram faixa); sombra dura deslocada (`shadow.offsetX`); alinhamento esquerda/centro/direita; espaço entre linhas; rodízio de cores por bloco; palavra-soco (o destaque dito mais alto do corte, maior e noutra cor); números viram destaque; entradas novas voar, giro, elástico e queda; zonas prontas (topo/centro/faixa/rodapé). A tela também mostra o que já existia escondido: cor do contorno, sombra (cor, desfoque, deslocamento), espaço entre letras, largura da linha, pausa que fecha o bloco, tempo máximo, duração da entrada, opacidade do karaokê. 8 modelos novos: Contorno forte, Pílula, Caixa na fala, Ciclo de cores, Condensada neon, Fita amarela, Gigante, Documentário. A prévia passou a desenhar rotação (carimbo/giro) e a caixa igual à do editor.
- **Overlays de transição da pessoa** (aba Transições → "Seus overlays"): ela adiciona vídeos ou uma pasta de pacote; cada arquivo é convertido UMA vez para WebM VP9 com alfa 720×1280 (`electron/ressoa/overlays`): com transparência (ProRes 4444 etc.) só converte; sem transparência vira alfa pelo brilho com a cor desmultiplicada (≈ modo Tela: luz, queima de filme — inclusive as que enchem o quadro, como o 5.mov do pacote); só fundo BRANCO do primeiro ao último quadro vira alfa pelo escuro (≈ Multiplicar). Testado com 2 arquivos reais do pacote: FC TR3 (ProRes 4444 4K com alfa, 0,8 s, cobre 100% em 0,32 s) e 5.mov (MJPEG 1080p sem alfa, film burn, cobre 100% em 0,83 s). O app mede a cobertura de cada quadro (média do alfa) e guarda o PICO: na aplicação, o pico cai exatamente na troca (tipos "Overlays" e "Misto"), revezando entre os cortes, e "Cobrir as emendas" põe os acentos primeiro onde um trecho do corte montado encosta no outro. Preview toca o WebM com alfa direto; a exportação lê o alfa com `-c:v libvpx-vp9` nos `.alpha.webm`. **Licença:** o app não traz overlays de terceiros; a biblioteca fica em `userData/ressoa-overlays` e não é enviada (o pacote de transições compartilhado no Drive é de outra conta — usar só com a licença de quem o comprou).

**Fase 8 — limpeza da fala e biblioteca de animações (2026-12-17):**
- **Limpeza** (Edição → aba Limpeza; `src/ressoa/cuts/cleanSpeech.ts`), para reflexão, aula e tutorial: tira respiros (ritmo Natural deixa ~0,5 s entre frases, Dinâmico ~0,18 s; folgas antes/depois das palavras), muletas ("ahn", "hum", o "é…" de hesitação, "né" solto), repetições coladas de 1–5 palavras (fica a última) e frases refeitas depois de pausa (fica a segunda). Ideias estudadas no apara_pausas/clean_edl da fabrica; ajustado com 3 falas reais: repetição com vírgula ("tão salgadas, tão salgadas") é ÊNFASE e fica; paralelismo ("já tive vontade de parar, já tive vontade de desistir") não é frase refeita — só é quando a última palavra da tentativa volta na segunda. Mostra a lista do que sai (dá para desmarcar) e o antes/depois; corta, esconde as emendas (zoom + som sem estalo) e relegenda alinhado. Nas 3 falas: 76–86 s → 62–80 s (natural) / 55–77 s (dinâmico).
- **Biblioteca de animações da pessoa** (Edição → aba Animações; `electron/ressoa/pieces`, servidor `server/desktop/pieceDirector.js` + rota `/api/desktop/ai/direct-pieces`): ela liga a pasta da fabrica (licença de uso pessoal: a pasta não é copiada nem alterada; nada da biblioteca vai no app). O app lê o catálogo (88 peças verticais: 76 por cima do vídeo + telas cheias de texto; as chaves de cada peça vêm do HTML dela — D.q/D.n), a IA recebe a fala com índices das palavras + o ROTEIRO/contexto escrito pela pessoa + as peças e devolve qual peça, em que palavra, quanto tempo e os textos (tirados da fala, no formato da peça). Cada peça é renderizada numa janela invisível isolada (sandbox; só lê a pasta da biblioteca e as fontes do Ressoa; da internet só GSAP + fontes do Google, guardados depois da 1ª vez), quadro a quadro (__tl.time) para WebM VP9 com alfa, e entra na faixa "Animações" (abaixo da legenda). **Visual personalizável:** estilo da biblioteca (os 12), cores (fundo das telas cheias, texto, bloco, marcador), fundo liso ou com textura e fontes do Ressoa para títulos/texto — o app responde o "marca/tema.css" da peça com o CSS gerado. Testado com peças reais (frase em tela cheia no estilo lousa com cores/fonte trocadas; palavra sobre cena escura com transparência) e com a IA real (Gemini) numa fala real.

**Editor em português, fontes do computador e atualizações (2026-12-17):**
- **Português (pt-BR) é o idioma padrão** (`src/i18n`): o ReaCut tinha chinês/inglês/turco; as ~1.200 frases das telas (`ui(zh, en)`), as 99 chaves do dicionário, as 278 mensagens de erro e o menu nativo passam pelo dicionário `locales/ptBR-ui.ts` (gerado; chave = a frase inglesa; frases com {0} são modelos). Inglês do sistema não troca o idioma (só se a pessoa escolher em Configurações); a preferência antiga ("English") foi zerada (chave nova). Conferido no app: menus, painéis, linha do tempo e rodapé em português.
- **"Verificar atualizações" removido** (menu Ajuda e Configurações): buscava versões do ReaCut original no GitHub. A atualização do Ressoa será interna (proposta: electron-updater com o feed no servidor do Ressoa, só para licença ativa, builds assinados).
- **Fontes do computador** na legenda e nas animações (`electron/ressoa/fonts.ts`, `FontPicker`): as instaladas no Windows/macOS aparecem na lista (a exportação já as desenha); "Mais fontes: Arquivos / Pasta" copia .ttf/.otf para a pasta do app (ex.: as 20 fontes da fabrica, Google Fonts baixadas), registra para a exportação e para a prévia (FontFace com os bytes). Nas animações, fonte instalada vira `local()` e adicionada vira arquivo.
- **Exportação com transparência conferida** com a função real: animação da biblioteca (escurece e deixa o vídeo aparecer) e overlay de transição (cobre no pico) saem certos; a prévia toca o WebM com alfa direto.
- **Sem importador do CapCut**: saíram os itens "Importar rascunho/projeto do CapCut" (menu Arquivo e menu do app). O código de importação ficou, sem uso.
- **Marca RessoaApp**: ícone do programa (`build/icon.png/.ico/.icns`) e do cabeçalho/"Sobre" (`public/icons/ressoa.png`) feitos do símbolo do logo do site (coração + balão em R + ondas), branco sobre o turquesa do app, gerados por `npm run icons` (`scripts/generate-icon.ts`; a pasta `build/` não vai para o Git, então rode antes de empacotar); a janela usa o mesmo ícone no modo dev. Todo "ReaCut" que aparece para a pessoa virou "RessoaApp" (menus, diálogos de projeto, mensagens). Ficaram: o crédito "baseado no ReaCut (MIT)" no Sobre, os avisos de licença e os nomes internos (`.reacut`, `reacut-media://`, ferramentas `reacut_*`).
- **ffmpeg/ffprobe escolhido em Configurações é conferido** (nome certo e responde a `-version`); antes dava para escolher qualquer arquivo e o app passava a dizer "ffprobe não disponível" (em chinês). Essas mensagens agora saem em português, sem o prefixo técnico do Electron.

**Fase 5a — Legendas v2: estilo em massa (2026-12-17):** botão "Legendas" abre a tela com abas Estilo, Palavras, Modelos de animação (5b) e Referências (5c). Um **modelo de legenda** (`src/ressoa/captions/templates.ts`) vale para a transcrição inteira e sempre define **fonte padrão + fonte de destaque**, tamanhos (destaque e palavras de ligação proporcionais), maiúsculas/minúsculas, layout (empilhado ou em linha), altura na tela (zona segura do Reels: nada nos 260 px de baixo), palavras por bloco, entrada (corte seco, desfoque→nítido, aparecer, pop, subir), revelação palavra a palavra, contorno, sombra e destaques por corte. Modelos prontos: Pregação (das referências), Corte seco (motion-vox), Contorno, Editorial, Simples; dá para salvar os seus. Aplica em todos os cortes de uma vez ou só no timeline aberto (o vídeo completo fica com a legenda simples). Cada palavra vira um texto próprio (o preview e a exportação do editor já desenham; ganharam itálico, peso, espaçamento e sombra). Aba Palavras: liga/desliga destaque e corrige o texto; vale para todos os cortes do vídeo e fica guardado junto da transcrição. Fontes OFL embutidas (Archivo Black, Inter, Archivo Narrow, Playfair Display Itálico, Fraunces, Permanent Marker) em `public/fonts/ressoa`.

**Fase 5b — Modelos de animação (2026-12-17):** aba com galeria: cada modelo anima uma frase de exemplo (o mesmo motor dos cortes, desenhado num canvas pequeno; respeita "reduzir movimento"); "Usar" leva para a aba Estilo, que agora tem prévia ao vivo ao lado dos ajustes; modelos salvos podem ser excluídos. Novidades no motor: **karaokê** (bloco aparece apagado e cada palavra acende quando é falada — dois textos por palavra) e layout **espalhado** (uma palavra por linha alternando duas colunas, como na referência). Modelos prontos novos: Espalhado, Karaokê e Gigante (uma palavra por vez).

**Fase 6d — Trilha (2026-12-17):** aba Trilha na Edição. O modelo de edição ganhou `music` (clima + mixagem: volume nas pausas, quanto abaixa na fala, entrada/saída suaves); a **música em si é escolhida por projeto** (`ressoa.musicPick.<projeto>`): da **busca em bibliotecas livres** que o editor já tinha (Incompetech CC BY / Openverse CC0·CC BY; só as palavras-chave saem da máquina; o clima preenche a busca: Inspirador, Reflexivo, Tenso, Épico, Energético, Leve) ou **do computador**. Cada corte ganha uma faixa "Trilha" (reaplicar troca, não acumula), com entrada/saída suaves e, se a música for mais curta que o corte, repetição com emenda suave. **Ducking pelas próprias palavras da transcrição** (sem análise de áudio): a música abaixa ~13 dB enquanto alguém fala e volta nas pausas (pausas < 0,6 s não contam). Crédito da música aparece para copiar (obrigatório no post em CC BY). Em **Publicar**, opção "Volume padrão das redes" (ligada): a mixagem final sai em **−14 LUFS** (loudnorm + limitador; conferido no ffmpeg: tom de −30 dB saiu em −14,0 LUFS). **3 faixas incluídas no app** (funcionam sem internet): Walking Away, Make Funk e Happy Dance, do HoliznaCC0, em CC0 1.0. Foram baixadas dos originais do Free Music Archive em 17/12/2026, com a licença conferida na página de cada faixa, e convertidas para AAC 128k; somam 7,6 MB em `editor/public/ressoa-music/`, com a prova da licença em `LICENCA.md`. Ficam em `ressoa:bundled-music`, copiadas uma vez para `userData/ressoa-assets`, com `musicCredit` `ressoa:<id>`. **Sem música escolhida, aplicar usa a faixa do clima:** Walking Away para Inspirador e Reflexivo, Make Funk para Energético (com ganho de 0,6 para igualar o volume) e Happy Dance para Leve. Tenso e Épico não têm faixa incluída e pedem a busca ou um arquivo. Nada vem dos arquivos da fabrica.

**Fase 6c — Sons de efeito (2026-12-17):** aba Sons na Edição. O modelo de edição ganhou `sounds`: um som para as **transições** (ou, sem transição, para as 2 trocas de enquadramento mais espaçadas), um para as **palavras de destaque** (até N por corte, ≥ 2,5 s entre eles) e um para a **entrada do momento P&B**, com volume geral. Cada som entra numa faixa de áudio própria, "Efeitos sonoros" (reaplicar troca, não acumula), com o **ponto forte caindo no instante marcado** (o whoosh já vem subindo antes da troca); no máximo **3 sons de cinema** (graves, whoosh, subidas) por corte; nada encavalado (≥ 0,6 s) nem colado no começo/fim. **Banco de 15 sons, todos livres:** 10 sintetizados do ReaCut (MIT) e 5 **sintetizados pelo próprio Ressoa** em código (Grave de cinema, Subida, Swoosh grave, Toque, Batida — `soundSynth.ts`, gerados uma vez em `userData/ressoa-assets` via `ressoa:sound-asset`). Dá para ouvir cada som na tela. Modelos prontos com sons próprios por gênero (Calmo, Documentário e Sem efeitos ficam sem som). Modelos salvos antes: os prontos voltam com os sons deles; os próprios, sem som. Nenhum som da fabrica entra no Ressoa.

**Arranjo da tela para criação de Reels/Shorts (2026-12-17):** o fluxo virou um **trilho de etapas** na esquerda — 1 Vídeo (baixar/abrir e gerar cortes), 2 Cortes (galeria em cartões com título, duração, começo da legenda, aprovar/descartar, "Mais cortes" e o "Vídeo completo"), 3 Legenda e 4 Edição (as telas que eram janelas agora são painéis fixos, sempre do vídeo do corte aberto; "Refazer legenda simples" fica na Legenda), 5 Publicar (exporta numa pasta, um .mp4 9:16 por corte — os aprovados, ou todos os não descartados —, em fila, um erro não para os outros, sem sobrescrever arquivos) — e "Ferramentas" guarda as abas do editor (Mídia, Áudio, Texto, Figurinhas, Efeitos…). O topo ficou só com "Publicar cortes". Situação dos cortes fica em `ressoa.cutStatus.<projeto>`.

**Modelos por gênero (2026-12-17):** Trailer, Documentário, Thriller, Revista e Comédia — cada um como par (modelo de legenda + modelo de edição com o mesmo nome), com nomes e valores do próprio Ressoa. A fabrica é de uso pessoal ("Não compartilhe"): os modelos dela NÃO vão no app; os gêneros foram criados do zero, inspirados só na ideia de estilos por gênero.

**Fase 6b — Transições e efeitos na legenda (2026-12-17):** aba Transições na Edição: **acentos de transição** numa faixa "Transições" (acima do vídeo, abaixo da legenda) — **painel** de cor que atravessa a tela e cobre o quadro exatamente na troca de enquadramento (esconde o pulo, ~0,36 s) e **flash** de cor (~0,2 s, opacidade 0,7); "alternar" nunca repete o mesmo seguido; o 1º vai na entrada do momento P&B; ≥ 6 s entre eles, longe de começo/fim, até N por corte; flash branco é trocado por cor quente. A cor vem de uma imagem sólida gerada e importada pelo app (`ressoa:solid-asset`). Na Legenda, grupo **Efeitos**: brilho (sombra colorida sem deslocamento), sublinhado nas palavras de destaque (novo campo `underline` no texto, desenhado igual no preview e na exportação) e carimbo (destaque entra grande, treme e assenta em ~0,22 s).

**Fase 6a — Edição: vídeo (2026-12-17):** botão "Edição" com abas Vídeo, Transições (6b), Sons (6c) e Trilha (6d). **Modelo de edição** (`src/ressoa/edit`) aplicado em todos os cortes de uma vez (o vídeo completo fica como está): **cor** (Neutro, Cinema quente, Contraste, Frio, Preto e branco — via ajustes do editor), **zoom nas frases** (troca de enquadramento perto/longe no começo das frases, presa às palavras; densidade calma/média/intensa = no máximo 6/3,5/2,2 s sem mudança; força suave/média/forte; aproximação lenta dentro de cada trecho; "batida" rápida de ~5 quadros nas palavras de destaque) e **momento P&B** (uma pergunta forte por corte sem cor, com a legenda em amarelo-limão, como na referência). O zoom é só quadro-chave de escala (dois a 1 quadro de distância = pulo); o P&B divide o vídeo, e reaplicar junta os pedaços antes. Modelos prontos: Pregação, Calmo, Intenso, Sem efeitos. Regras de contenção estudadas na fabrica/motion-vox, reimplementadas — **nenhum arquivo da fabrica (uso pessoal) entra no Ressoa**.

**Fase 5c — Referências estudadas pela IA (2026-12-17):** aba Referências: a pessoa adiciona vídeos/imagens (só os escolhidos no diálogo) e escreve ideias de edição/animação. O app tira quadros LOCALMENTE com ffmpeg — uma folha 4×2 com 8 momentos e uma tira 8×2 com 16 quadros seguidos (10/s) que mostra como as palavras entram — e manda só esses quadros + as ideias para `POST /api/desktop/ai/study-captions` (até 8 imagens, 1,5 MB cada; uso registrado como `study_captions` por imagem). A IA (Claude ou Gemini, com visão; o `llmJsonService` ganhou `images` opcional) faz primeiro a LEITURA (letra, destaque, tamanho/posição, cor, ritmo, entrada) e depois o MODELO, só com as fontes embutidas e as animações que o editor desenha. O app valida (`normalizeTemplate`), mostra a leitura e a prévia animada; "Salvar modelo" ou "Usar e ajustar". "Treinar" = estudar de novo com mais referências marcando "Refinar o modelo atual" (o modelo vai como base).

**Mais cortes (2026-12-17):** botão "Mais cortes" pede à IA outros trechos do vídeo do timeline aberto, sem repetir nenhum já sugerido (inclusive os apagados). Cada vídeo guarda em `userData/transcripts` a transcrição, as frases, os momentos de fala e o histórico de sugestões (`suggested`, até 300) — não transcreve de novo. O servidor recebe `existing` (prompt "JÁ SUGERIDOS" + filtro de sobreposição) e o app filtra de novo por garantia. Os cortes novos entram antes do "Vídeo completo", continuando a numeração.

**Preview leve (2026-12-17):** proxy de preview (960p H.264) ligado por padrão — vídeos do YouTube em 4K/VP9 travavam o timeline do vídeo completo; o proxy usa decodificação pela placa de vídeo e tem até 3 h para ser gerado. O download prefere H.264 na resolução escolhida.

**Transcrição local (decisão 2026-12-17):** a tela de Cortes oferece "No computador (grátis)" — whisper.cpp oficial (release `b5907`, `whisper-blas-bin-x64.zip`, CPU + OpenBLAS) com o modelo `ggml-large-v3-turbo-q5_0.bin` (~574 MB, Hugging Face), baixados no 1º uso com SHA-256 fixo e guardados em `userData/whisper` — ou "Na nuvem" (Groq, usa créditos). Só a fala (sem louvor) é transcrita; o tempo por palavra vem de `-ml 1 -sow`. Mac ainda sem executável pronto (só xcframework): usa a nuvem até compilarmos o whisper-cli para macOS. Próximo: GPU (CUDA/Vulkan) para acelerar.

**Legenda na geração = bruta (decisão 2026-12-17):** os cortes e o vídeo completo saem com legenda simples e igual para todos os tipos (branca com contorno, embaixo, sem animação nem título). Animação, posição e layout ficam para a **etapa de estilo** (Fase 5 — Legendas v2), que usa os estilos abaixo como ponto de partida. O botão "Legendar" refaz a legenda bruta depois de um ajuste manual.

**Estilo por tipo de vídeo (para a etapa de estilo — ainda não aplicados):**

| Tipo | Duração do corte | Enquadramento | Legenda | Extras |
|---|---|---|---|---|
| Podcast | 35–60 s | Foco em quem fala (troca de orador) | Palavra a palavra, destaque forte | Palavras de destaque, remoção de silêncios, gancho nos 3 s |
| Palestra | 35–60 s | Foco no orador ou empilhado (slide + orador) | Limpa, 2 linhas | Tarja com o tema (lower third) |
| Culto | 35–60 s | Foco no pregador | Elegante, ritmo calmo | **Cards de versículo** automáticos (`verseCardService`) |
| Aula | 35–60 s | Empilhado ou slide inteiro | Clara, alto contraste | Chips de palavra-chave |

Serviços de hoje que viram as regras de cada tipo: `videoClipSuggestionService` (escolha dos trechos), `videoClipStyleService` (layout/animação), `captionDirectorService`, `emphasisWordsService`, `motionGraphicsService`, `verseCardService`, `faceDetectionService` (enquadramento). A IA (sugestão e direção de estilo) usa os créditos (§2); enquadramento, legenda a partir da transcrição e render rodam no computador.

### Melhorias que continuam valendo

### 3.1 Editor (o maior ganho)
- **Prévia em tempo real**: `@remotion/player` usando as mesmas composições de `server/remotion/*` → o que se vê é exatamente o que renderiza. Acaba o ciclo "gerar prévia → esperar".
- **Timeline multitrilha**: vídeo, legenda, palavras de ênfase, motion graphics, música/SFX; trim com alças, split (S), ripple delete, snap em início/fim de palavra, waveform, zoom.
- **Desfazer/refazer** ilimitado (histórico de comandos) e **atalhos** (J/K/L, I/O, espaço, ←/→ por frame).
- **Edição pelo texto**: apagar palavras na transcrição corta o vídeo; remover automaticamente silêncios e vícios ("é…", "né", "tipo") → jump cuts.
- **Corte multissegmento**: um recorte formado por vários trechos não contíguos (hoje é só `startSeconds/endSeconds`). Modelo: `segments: [{start, end}]`.
- **Formatos**: 9:16, 1:1, 4:5, 16:9 a partir do mesmo projeto.

### 3.2 Legendas
- Word-level (whisper.cpp e Groq devolvem tempo por palavra); **editor por palavra** (arrastar tempo, dividir/juntar, corrigir texto sem perder sincronia).
- **Templates de legenda** salvos (fontes, cores, animação, posição) e aplicação em lote.
- Fontes locais do sistema + fontes do projeto; emojis automáticos opcionais.
- **Tradução** da legenda (pt → en/es) via LLM mantendo os tempos.
- Exportar SRT/VTT/ASS e queimar ou gerar arquivo separado.
- Área segura do Shorts/Reels/TikTok sobreposta na prévia (evita texto atrás da UI do app).

### 3.3 Cortes
- **Reframe dinâmico**: seguir o rosto ao longo do tempo (keyframes suavizados), não um crop fixo; troca automática de orador em podcast (diarização + detecção de quem fala).
- **Pontuação de potencial viral** por corte (gancho nos 3 s, payoff, contexto) — reaproveitar a lógica da skill `corte-viral`.
- Detecção de cenas e de "gancho" para sugerir o início do corte.
- **Lote**: aprovar N cortes → render em fila em segundo plano, com notificação do sistema.
- Saída: pasta de exportação organizada por projeto. **Publicação (YouTube, Instagram) fica para depois** — ver §7.

## 4. Fases

| Fase | Entrega | Critério de pronto |
|---|---|---|
| **0 — Spike** ✅ Windows · ⏳ Mac | Electron baixa vídeo do YouTube localmente; ffmpeg + Deno embarcados; yt-dlp com auto-update — ver [`desktop/`](../desktop/README.md) | Baixou vídeo do canal real no Windows **sem cookies**; falta testar no Mac (Apple Silicon e Intel) |
| **1 — Token de acesso e planos** 🚧 (feito: tabelas, token, licença Ed25519, ativação/renovação/desativação, CLI admin, tela "Ativar Ressoa"; falta: webhook do Mercado Pago, e-mail do token, painel admin) | Servidor: planos com limites (computadores, contas de publicação, créditos), geração de token, webhook do Mercado Pago (aprovado, renovado, cancelado, reembolso), e-mail com o token, ativação/renovação de licença Ed25519, painel admin (liberar, bloquear, estender, liberar computador). App: tela "Ativar Ressoa", verificação offline, tolerância sem internet | Compra aprovada → token chega por e-mail → ativa o app até o limite de computadores do plano. Plano cancelado ou token bloqueado → app volta para a ativação quando a licença vence |
| **2 — Editor base (fork do ReaCut)** 🚧 (feito: fork em `editor/`, roda no Windows, marca Ressoa, agente Codex desligado, licença por token com bloqueio de todos os canais do editor, botão "YouTube" que baixa e importa na biblioteca — testado no Windows em 2026-12-17; falta: tradução pt-BR, teste no Mac) | Fork do ReaCut como app Ressoa Desktop; migrar download (yt-dlp) e licença por token para o processo principal dele; tela "Ativar" e "Novo projeto" em React; tradução pt-BR; desligar o agente Codex; testar no Windows | Ativa com token, baixa um vídeo, abre no editor, corta e exporta, no Windows e no Mac |
| **2b — Cortes automáticos por tipo** 🚧 (feito: botão "Cortes" com origem YouTube / vídeo do computador / vídeo do projeto, tipo + quantidade, áudio extraído no PC, rotas `/api/desktop/ai/{transcribe,suggest-clips}` autenticadas pela licença com registro de uso em `ai_usage`, projeto com 1 timeline 9:16 por corte e legenda animada por tipo; testado com IA simulada; falta: teste com a IA real no servidor, enquadramento no rosto, cards de versículo) | Tela de tipo (Podcast/Palestra/Culto/Aula) + quantidade; transcrição; sugestão de N cortes por tipo; gerador do `.reacut` (1 timeline por corte, 9:16, legenda animada, extras do tipo) | Escolher "Culto, 5 cortes" gera 5 timelines prontos para editar |
| **3 — IA com créditos** | Servidor: carteira e extrato de créditos, proxy de IA (transcrição + textos) com reserva/cobrança/estorno, pacotes avulsos no Mercado Pago. App: saldo e extrato, custo estimado antes de cada ação, "comprar créditos"; whisper.cpp local grátis como alternativa | Transcrever e sugerir cortes desconta o custo real; saldo zerado bloqueia só a IA; transcrição local funciona sem créditos |
| **4 — Editor v2** | Já coberto em boa parte pelo ReaCut (timeline, desfazer, atalhos, keyframes). Fica: edição pelo texto (apagar palavra corta o vídeo) | Ajuste reflete na prévia em < 100 ms |
| **5 — Legendas v2** | Editor por palavra, templates, tradução, área segura, export | — |
| **6 — Cortes v2** | Reframe ONNX dinâmico, remoção de silêncio, multissegmento, score viral, lote, encoder de hardware; **Python removido** | Render de 60 s em < 1 min num Mac M1 |
| **7 — Distribuição** | Assinatura Apple (Developer ID + notarização) e Windows (Azure Trusted Signing ou certificado OV), auto-update via GitHub Releases, instaladores `.dmg`/`.exe`, relatório de falhas | Instala sem alerta de segurança e atualiza sozinho |
| **8 — Enxugar o servidor** | Exportar dados úteis da web (vídeos, transcrições, cortes, estilos) e importar no desktop; remover do servidor render, yt-dlp, Remotion, Python e as telas de vídeo do front web | Servidor só faz planos, tokens, pagamentos, licença, créditos e repasse da IA |

O código de vídeo da web continua no repositório até a Fase 8: ele é a fonte do que será movido para `desktop/core`.

## 5. Riscos e pontos de atenção

- **Termos do YouTube**: baixar vídeos é sensível. Posicionar o produto para o **conteúdo do próprio usuário** e deixar isso claro na UI.
- **yt-dlp quebra com mudanças do YouTube** → auto-update obrigatório e mensagem clara ("atualize / use os cookies do navegador").
- **Pirataria do app**: a licença assinada impede licença falsa, mas um app Electron pode ser modificado para pular a checagem. Na Fase 7 (obrigatório no instalador): ligar os *fuses* do Electron `onlyLoadAppFromAsar` e `EnableEmbeddedAsarIntegrityValidation`, desligar `RunAsNode` e `NODE_OPTIONS`, e assinar o executável. Sem isso dá para rodar o `app.asar` com outro Electron e trocar servidor/chave. Aceitar que proteção total não existe em app local; o que precisa de garantia (créditos de IA) fica no servidor.
- **Riscos aceitos da licença**: um computador desativado ou bloqueado ainda roda até a licença vencer (até 7 dias) se ficar sem internet; o ID da máquina é um hash do ID do sistema e pode ser imitado por quem souber; no Linux sem cofre a licença fica em texto (presa ao ID da máquina). Relógio atrasado de propósito é detectado (o app guarda o maior horário já visto).
- **Tolerância offline**: é o prazo que o app funciona sem falar com o servidor. Sem prazo, quem cancelasse o plano poderia desligar a internet e usar para sempre. Curta demais incomoda quem edita sem internet; longa demais atrasa o bloqueio. Começar com 7 dias. (A IA precisa de internet de qualquer jeito.)
- **Custo da IA**: preço dos provedores muda; o preço do crédito precisa de margem e revisão periódica. Limite de gasto mensal configurado nos provedores como trava de segurança.
- **Transcrição local em PC fraco**: whisper `large-v3-turbo` sem GPU é lento. Escolher o modelo pelo hardware e sugerir a nuvem (com créditos) quando o PC for lento.
- **Privacidade**: o áudio (transcrição na nuvem) e o texto (IA) passam pelo servidor e pelos provedores. Informar nos termos; não guardar áudio no servidor depois de transcrever.
- **Custos de assinatura de código**: Apple Developer US$ 99/ano; certificado Windows (Trusted Signing ~US$ 10/mês ou OV anual). Sem isso o Windows/macOS alertam ou bloqueiam o instalador.
- **Tamanho do instalador**: Electron + ffmpeg + whisper.cpp ≈ 200 MB; modelos (whisper, ONNX) e o Chrome do Remotion baixados sob demanda no primeiro uso.
- **Mac Intel vs Apple Silicon**: gerar builds `arm64` e `x64` (ou universal).
- **Front legado** (react-boilerplate, redux-saga, libs sem uso): migrar só as telas de vídeo e enxugar dependências.

## 6. Decisões

**Tomadas (2026-12-16)**
1. **Download, edição e render são locais.** O vídeo nunca vai para o servidor.
2. **A web libera o acesso e fornece a IA por créditos.**
3. **Acesso por token**: a pessoa compra um plano, recebe um token de acesso e ativa o Ressoa Desktop com ele.
4. **Pagamento pelo Mercado Pago**: assinatura no cartão + pagamento único (Pix, cartão, boleto) por período + pacotes de créditos avulsos.
5. **O plano define os limites**: computadores (ex.: 1, 2 ou 3), contas de publicação (ex.: 1, 3 ou 5) e créditos de IA por ciclo.
6. **IA por créditos**: cada plano traz créditos; o uso desconta; acabou, compra pacote avulso.
7. **Créditos do plano zeram a cada ciclo**; avulsos não zeram com o ciclo.
8. **Publicação fica para depois** (§7).
9. **Editor base = fork do ReaCut** (MIT), em `editor/` (§3.0). O OpenCut foi avaliado e descartado por ora: versão clássica arquivada e a nova sendo reescrita do zero em Rust.

**Pendentes**
1. **Planos**: nomes, preços (mensal/anual) e os números de cada um (computadores, contas, créditos).
2. **Validade dos créditos avulsos**: sem validade ou 12 meses (recomendado)?
3. **Transcrição padrão**: nuvem com créditos (rápida) ou local grátis (recomendado como padrão, com a nuvem como opção)?
4. **Tolerância offline**: 7 dias (recomendado).

## 7. Depois do roadmap: publicação

Registrado para quando voltar ao assunto. Tudo sai direto do computador pelas APIs oficiais; os vídeos nunca passam pelo servidor. O número de contas conectadas respeita o limite do plano (o servidor guarda só o ID de cada conta).

- **YouTube Shorts**: `videos.insert` com upload retomável; agendamento nativo (`publishAt`), funciona com o PC desligado. Código de referência: `server/services/youtubeApiService.js` e `youtubeOAuthService.js`.
- **Instagram Reels**: conta profissional; app na Meta com "Business Login for Instagram"; contêiner `REELS` + upload retomável em `rupload.facebook.com` → `media_publish`. Sem agendamento pela API. Limite de ~50 publicações/24 h por conta. Acesso padrão basta para as próprias contas; contas de terceiros exigem App Review e verificação da empresa.
