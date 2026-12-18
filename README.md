# Ressoa

Editor de vídeo para **cortes de pregação**: baixa o vídeo, transcreve, a IA escolhe os melhores cortes (9:16),
e o app faz legenda, recorte, edição e exporta — tudo **no computador** (Windows e Mac).

## Pastas

| Pasta | O que é |
|-------|---------|
| `editor/` | **O app de desktop** (Electron + React). Base: ReaCut (MIT). É o que vai para o instalador. |
| `editor/ai/` | A IA do app (escolha de cortes, Estudar edição, trechos de legenda, transcrição na nuvem). Roda **dentro do app**, com as chaves de IA de cada pessoa. |
| `server/` | Servidor de **licença por token de acesso** — fica para a assinatura pela web, no futuro. Hoje o app roda em **modo local** e não precisa dele. |
| `docs/` | `MANUAL.md` (instalação e uso) e `PLANO-DESKTOP.md` (histórico e decisões). |

## App (editor/)

```bash
cd editor
npm install
npm run dev                  # desenvolvimento
npm test                     # testes do editor (vitest)
npm run test:ai              # testes da IA (node --test)
npm run dist:win             # instalador do Windows (release/Ressoa-<versão>-x64-Setup.exe)
npm run dist:mac:installer   # instalador do Mac (.dmg) — só num Mac (ou pelo GitHub Actions)
```

O modo vem de `editor/package.json` → `"ressoa".mode`:

- `"local"` (atual): sem ativação; a IA usa as chaves guardadas em **Configurações › Chaves de IA**.
- `"server"` (futuro): ativação por token no servidor (`"ressoa".apiUrl` em HTTPS e `"ressoa".licensePublicKey`).

Os instaladores do Windows e do Mac também saem pelo GitHub Actions (`.github/workflows/release.yml`) ao criar uma tag `v*`.

## Servidor de licença (server/)

```bash
npm install
cp .env.example .env                                   # banco PostgreSQL + LICENSE_SIGNING_KEY
npm run control:migrate                                # planos, tokens e computadores ativados
npm run license -- keygen                              # chave que assina as licenças
npm run license -- create-token --plan pro --days 30   # token de acesso (também: plans, list, extend, block, devices…)
npm start
npm run test:server
```

Rotas: `GET /api/health` e as de ativação, renovação e desativação em `/api/desktop`.
