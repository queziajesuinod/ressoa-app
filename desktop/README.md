# Ressoa Desktop — Fase 0 (spike)

App Electron que **baixa vídeos do YouTube na máquina do usuário** (IP residencial + sessão do
navegador), resolvendo o bloqueio "confirme que não é um robô" que o servidor web sofre.
Plano completo: [`docs/PLANO-DESKTOP.md`](../docs/PLANO-DESKTOP.md).

## Rodar

```bash
cd desktop
npm install          # npm 11+: aprove os scripts do ffmpeg-static e do deno (já em allowScripts)
npm test             # testes unitários (node --test)
npm start            # abre o app (1ª vez baixa o binário do Electron)
```

Menu **Ressoa → Abrir Ressoa Web** abre a UI web atual (`RESSOA_WEB_URL`, padrão
`http://localhost:3010`) numa janela isolada, sem acesso às APIs locais.

## O que vem embarcado

| Binário | Origem | Atualização |
|---|---|---|
| ffmpeg | `ffmpeg-static` (npm) | junto com o app |
| Deno (runtime JS que o yt-dlp exige desde 2025.11) | `deno` (npm oficial) | junto com o app |
| yt-dlp | release oficial no GitHub, baixado no 1º uso, **SHA-256 conferido** | `yt-dlp -U` semanal + botão "Atualizar" |

Arquivos do usuário: `<userData>/bin/yt-dlp[.exe]`, `<userData>/settings.json`; vídeos em
`~/Vídeos/Ressoa` (configurável).

## Cookies (sessão do YouTube)

- **Sem cookies**: funciona para a maioria dos vídeos públicos a partir de um IP residencial.
- **Do navegador**: macOS — Safari/Chrome/Firefox. **Windows — use Firefox**: Chrome/Edge/Brave
  (v127+) criptografam os cookies por app e o yt-dlp não consegue lê-los.
- **cookies.txt**: exporte do navegador logado (formato Netscape) e escolha o arquivo.

## Estrutura

```
src/main/
  main.js            janelas, menu, hardening (sandbox, navegação, permissões)
  ipc.js             canais IPC (só aceita a página local) + envelope {ok,data|error}
  binaries.js        ffmpeg/Deno embarcados; instala/atualiza o yt-dlp (single-flight)
  downloader.js      roda o yt-dlp, emite progresso, cancela a árvore de processos
  settings*.js       preferências validadas
  ytdlp/             módulos puros (args, progresso, erros, URL, assets) — cobertos por testes
src/preload/         ponte contextBridge (window.ressoaDesktop)
src/renderer/        tela da Fase 0 (HTML/CSS/JS puro, CSP estrita)
```

## Critério de pronto da Fase 0

- [x] Windows: app abre, instala o yt-dlp e resolve formatos 1080p sem cookies (simulação)
- [x] Windows: download completo de um vídeo do canal real, sem cookies (2026-12-16)
- [ ] macOS (Apple Silicon e Intel): mesmo teste

Fora do escopo do spike (fases seguintes): empacotamento/assinatura (Fase 6), integração com a UI
web e `packages/core` (Fase 1).
