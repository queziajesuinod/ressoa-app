# ressoa-app

SaaS multi-tenant para **transcrever vídeos do YouTube, gerar cortes verticais (9:16) com legenda e publicar** — base extraída do módulo de vídeos do Portal IECG.

- **Cada contrato = um tenant**, com **schema Postgres próprio** (`t_<slug>`). Isolamento por schema-per-tenant.
- Usuário conecta o próprio canal do YouTube (OAuth), sincroniza, transcreve (API paga Groq), gera cortes e publica/baixa.
- Banco de dados **separado** do portal.

## Arquitetura de tenancy

Dois planos no mesmo banco:

| Plano | Schema | Conteúdo |
|-------|--------|----------|
| Controle | `control` | `tenants` (contratos), `users` (login), `user_tenants` (vínculo) |
| Por contrato | `t_<slug>` | dados de vídeo: canais, vídeos, transcrições, clips |

Fluxo do request: JWT → `tenantContext` resolve o contrato → injeta `req.models.*` já ligados ao schema do contrato (`Model.schema(t_slug)`, pool-safe). O código do módulo de vídeo roda sem saber que é multi-tenant.

## Estrutura (Fase 0)

```
server/
  config/config.js            # config do Postgres (tenancy dinâmica, sem searchPath fixo)
  db/
    index.js                  # init do Sequelize + carrega models de controle e tenant
    tenancy.js                # schemaForTenant, provisionTenantSchema, tenantModels
    tenantMigrations.js       # runner das tabelas POR-tenant (dinâmico por schema)
  models/
    control/                  # Tenant, User, UserTenant (schema control)
    tenant/                   # (Fase 2) models do vídeo, sem schema fixo
  middlewares/
    autenticado.js            # JWT
    tenantContext.js          # resolve contrato + injeta req.models
  migrations/                 # migrations do PLANO DE CONTROLE (sequelize-cli)
  routers/health.js
  scripts/smokeTenancy.js     # prova o isolamento entre dois contratos
  index.js                    # boot Express
```

## Rodar

```bash
cp .env.example .env               # ajuste DB_* para um Postgres próprio (NÃO o do portal)

# IMPORTANTE: --ignore-scripts evita um `prepare: husky install` herdado de
# algumas dependências (erro de publicação delas). Depois roda o DLL manualmente.
npm install --ignore-scripts
npm run build:dll                  # bundle DLL de dev (uma vez)

npm run control:migrate            # cria schema control + tabelas
npm run smoke:tenancy              # prova o isolamento schema-per-tenant
npm run smoke:auth                 # prova signup->schema + login
npm start                          # sobe API (/api/*) + frontend (mesma porta 3010)
```

O `server/` serve **tanto a API (`/api/*`) quanto o frontend React** (dev: webpack-hot-middleware; prod: `npm run build` + `npm run start:prod`). Front em `http://localhost:3010`, login em `/login`, cadastro em `/cadastro`.

## Roadmap

- **Fase 0 — Scaffold** ✅ repo + fundação schema-per-tenant
- **Fase 1 — Plano de controle**: cadastro/login self-service, provisionamento de contrato
- **Fase 2 — Módulo de vídeo (tenant-scoped)**: portar models/services/rotas/frontend
- **Fase 3 — Transcrição Groq**: substituir Whisper local
- **Fase 4 — Clips**: render (ffmpeg/face-track) + publish por tenant
- **Trilha paralela — OAuth Google**: verificação do app (escopos youtube.*)
