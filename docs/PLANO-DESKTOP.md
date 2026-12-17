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

**Fase 5a — Legendas v2: estilo em massa (2026-12-17):** botão "Legendas" abre a tela com abas Estilo, Palavras, Modelos de animação (5b) e Referências (5c). Um **modelo de legenda** (`src/ressoa/captions/templates.ts`) vale para a transcrição inteira e sempre define **fonte padrão + fonte de destaque**, tamanhos (destaque e palavras de ligação proporcionais), maiúsculas/minúsculas, layout (empilhado ou em linha), altura na tela (zona segura do Reels: nada nos 260 px de baixo), palavras por bloco, entrada (corte seco, desfoque→nítido, aparecer, pop, subir), revelação palavra a palavra, contorno, sombra e destaques por corte. Modelos prontos: Pregação (das referências), Corte seco (motion-vox), Contorno, Editorial, Simples; dá para salvar os seus. Aplica em todos os cortes de uma vez ou só no timeline aberto (o vídeo completo fica com a legenda simples). Cada palavra vira um texto próprio (o preview e a exportação do editor já desenham; ganharam itálico, peso, espaçamento e sombra). Aba Palavras: liga/desliga destaque e corrige o texto; vale para todos os cortes do vídeo e fica guardado junto da transcrição. Fontes OFL embutidas (Archivo Black, Inter, Archivo Narrow, Playfair Display Itálico, Fraunces, Permanent Marker) em `public/fonts/ressoa`.

**Fase 5b — Modelos de animação (2026-12-17):** aba com galeria: cada modelo anima uma frase de exemplo (o mesmo motor dos cortes, desenhado num canvas pequeno; respeita "reduzir movimento"); "Usar" leva para a aba Estilo, que agora tem prévia ao vivo ao lado dos ajustes; modelos salvos podem ser excluídos. Novidades no motor: **karaokê** (bloco aparece apagado e cada palavra acende quando é falada — dois textos por palavra) e layout **espalhado** (uma palavra por linha alternando duas colunas, como na referência). Modelos prontos novos: Espalhado, Karaokê e Gigante (uma palavra por vez).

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
