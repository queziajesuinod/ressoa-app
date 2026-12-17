# Origem deste código (fork)

Esta pasta é um **fork do ReaCut** — editor de vídeo desktop de código aberto.

- Repositório original: https://github.com/Xiangyu-CAS/ReaCut
- Commit de origem: `6efefab2565b98c0ae122bc667257b3aa46e4896` (2026-12-01)
- Licença: **MIT** — ver [`LICENSE`](LICENSE) (Copyright (c) 2026 ReaCut contributors).
  Componentes de terceiros: [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) e [`licenses/`](licenses/).
  **Não apagar** esses arquivos: o aviso de copyright do MIT precisa acompanhar o app distribuído.
- Removido na cópia: `.git`, `.github` (workflows do projeto original) e `docs/screenshots`.

## O que o Ressoa muda

As mudanças do Ressoa ficam concentradas em arquivos próprios para facilitar trazer
atualizações do ReaCut no futuro:

- `electron/ressoa/` — licença por token, download do YouTube (yt-dlp) e demais integrações.
- `src/ressoa/` — telas do Ressoa (Ativar, Novo projeto) em React.
- Ajustes pontuais em arquivos do ReaCut são marcados com o comentário `// RESSOA:`.

Hoje (2026-12-17):

| Parte | Onde |
|---|---|
| Licença por token (verificação offline, cofre, renovação, relógio) | `electron/ressoa/license/`, `electron/ressoa/config.ts` |
| Bloqueio de todos os canais do editor sem licença | `electron/main.ts` → `handle()` |
| Tela "Ativar Ressoa" | `src/ressoa/RessoaGate.tsx`, montada em `src/main.tsx` |
| Download do YouTube (yt-dlp + Deno embarcado, SHA-256, auto-update) | `electron/ressoa/youtube/`, botão "YouTube" e `src/ressoa/YoutubeDialog.tsx` |
| Agente Codex desligado | `src/ressoa/flags.ts` |
| Marca Ressoa | `index.html`, `electron/main.ts` (título), `src/App.tsx` (marca e "Sobre"), `package.json` |
| Testes | `tests/ressoaLicense.test.ts`, `tests/ressoaYoutube.test.ts` |

Configuração do build em `package.json` → `"ressoa"` (`apiUrl`, `licensePublicKey`). Em desenvolvimento:

```powershell
$env:RESSOA_API_URL = "http://localhost:3010"; $env:RESSOA_LICENSE_PUBLIC_KEY = "<chave pública>"; npm run dev
```

## Trazer atualizações do ReaCut

```powershell
git clone https://github.com/Xiangyu-CAS/ReaCut reacut-upstream
cd reacut-upstream; git diff 6efefab2565b98c0ae122bc667257b3aa46e4896 HEAD --stat
```

Aplique o diff nesta pasta revisando os arquivos marcados com `// RESSOA:` e atualize o commit acima.
