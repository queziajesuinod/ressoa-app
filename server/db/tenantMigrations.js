/* eslint-disable no-await-in-loop */
const { sequelize, Sequelize } = require('./index');

// -----------------------------------------------------------------------------
// Migrations POR-TENANT.
//
// As tabelas do modulo de video (youtube_channels, youtube_videos,
// video_transcripts, video_clips, ...) vivem DENTRO do schema de cada contrato.
// O sequelize-cli nao serve aqui porque o schema de destino e dinamico, entao
// mantemos uma lista ordenada de migrations e aplicamos cada uma no schema do
// contrato, registrando o que ja rodou numa tabela de controle por-schema.
//
// Cada migration: { name, up(queryInterface, Sequelize, schema) }.
// Fase 0: lista vazia (so a infra). Fase 2 popula com as tabelas do video.
// -----------------------------------------------------------------------------
// Colunas em camelCase (os models de video nao usam `underscored`, entao Sequelize
// mapeia atributo -> coluna preservando o case, incluindo createdAt/updatedAt).
const uuidPk = (DataTypes) => ({
  type: DataTypes.UUID,
  primaryKey: true,
  allowNull: false,
  defaultValue: Sequelize.literal('gen_random_uuid()'),
});
const timestamps = (DataTypes) => ({
  createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
  updatedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
});

const TENANT_MIGRATIONS = [
  {
    name: '0001-create-youtube-channels',
    up: async (qi, DataTypes, schema) => {
      await qi.createTable({ tableName: 'youtube_channels', schema }, {
        id: uuidPk(DataTypes),
        ownerName: { type: DataTypes.STRING, allowNull: false },
        channelId: { type: DataTypes.STRING, allowNull: false, unique: true },
        channelName: { type: DataTypes.STRING, allowNull: true },
        channelThumbnailUrl: { type: DataTypes.STRING(1024), allowNull: true },
        uploadsPlaylistId: { type: DataTypes.STRING, allowNull: true },
        oauthRefreshToken: { type: DataTypes.TEXT, allowNull: true },
        oauthAccessToken: { type: DataTypes.TEXT, allowNull: true },
        oauthExpiresAt: { type: DataTypes.DATE, allowNull: true },
        oauthScopes: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
        active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
        lastSyncedAt: { type: DataTypes.DATE, allowNull: true },
        ytDlpCookies: { type: DataTypes.TEXT, allowNull: true },
        ytDlpCookiesUpdatedAt: { type: DataTypes.DATE, allowNull: true },
        ...timestamps(DataTypes),
      });
    },
  },
  {
    name: '0002-create-youtube-videos',
    up: async (qi, DataTypes, schema) => {
      await qi.createTable({ tableName: 'youtube_videos', schema }, {
        id: uuidPk(DataTypes),
        youtubeChannelId: {
          type: DataTypes.UUID,
          allowNull: false,
          references: { model: { tableName: 'youtube_channels', schema }, key: 'id' },
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        },
        videoId: { type: DataTypes.STRING, allowNull: false, unique: true },
        title: { type: DataTypes.STRING(512), allowNull: false },
        description: { type: DataTypes.TEXT, allowNull: true },
        publishedAt: { type: DataTypes.DATE, allowNull: true },
        thumbnailUrl: { type: DataTypes.STRING(1024), allowNull: true },
        durationSeconds: { type: DataTypes.INTEGER, allowNull: true },
        hasCaption: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        hasManualCaption: { type: DataTypes.BOOLEAN, allowNull: true },
        hasAutoCaption: { type: DataTypes.BOOLEAN, allowNull: true },
        captionLanguages: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
        captionCheckedAt: { type: DataTypes.DATE, allowNull: true },
        lastSyncedAt: { type: DataTypes.DATE, allowNull: true },
        ignored: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        ignoreReason: { type: DataTypes.STRING(32), allowNull: true },
        audioPath: { type: DataTypes.STRING(1024), allowNull: true },
        audioSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
        audioUploadedAt: { type: DataTypes.DATE, allowNull: true },
        videoPath: { type: DataTypes.STRING(1024), allowNull: true },
        videoSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
        videoUploadedAt: { type: DataTypes.DATE, allowNull: true },
        clipsRequested: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        ...timestamps(DataTypes),
      });
    },
  },
  {
    name: '0003-create-video-transcripts',
    up: async (qi, DataTypes, schema) => {
      await qi.createTable({ tableName: 'video_transcripts', schema }, {
        id: uuidPk(DataTypes),
        youtubeVideoId: {
          type: DataTypes.UUID,
          allowNull: false,
          unique: true,
          references: { model: { tableName: 'youtube_videos', schema }, key: 'id' },
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        },
        status: { type: DataTypes.ENUM('pending', 'processing', 'needs_audio_transcription', 'done', 'failed'), allowNull: false, defaultValue: 'pending' },
        source: { type: DataTypes.ENUM('caption_manual', 'caption_auto', 'whisper', 'whisper_api'), allowNull: true },
        language: { type: DataTypes.STRING(16), allowNull: true },
        transcript: { type: DataTypes.TEXT, allowNull: true },
        segments: { type: DataTypes.JSONB, allowNull: true, defaultValue: null },
        summary: { type: DataTypes.TEXT, allowNull: true },
        bulletPoints: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
        published: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        errorMessage: { type: DataTypes.TEXT, allowNull: true },
        processedAt: { type: DataTypes.DATE, allowNull: true },
        progressPercent: { type: DataTypes.DECIMAL(5, 2), allowNull: false, defaultValue: 0 },
        progressStage: { type: DataTypes.STRING(32), allowNull: true },
        seoKeywords: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
        seoMetaTitle: { type: DataTypes.STRING(160), allowNull: true },
        seoMetaDescription: { type: DataTypes.STRING(320), allowNull: true },
        seoSlug: { type: DataTypes.STRING(200), allowNull: true },
        category: { type: DataTypes.STRING(80), allowNull: true },
        speaker: { type: DataTypes.STRING(160), allowNull: true },
        ...timestamps(DataTypes),
      });
    },
  },
  {
    name: '0004-create-video-clips',
    up: async (qi, DataTypes, schema) => {
      await qi.createTable({ tableName: 'video_clips', schema }, {
        id: uuidPk(DataTypes),
        youtubeVideoId: {
          type: DataTypes.UUID,
          allowNull: false,
          references: { model: { tableName: 'youtube_videos', schema }, key: 'id' },
          onDelete: 'CASCADE',
          onUpdate: 'CASCADE',
        },
        position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
        startSeconds: { type: DataTypes.DECIMAL(10, 3), allowNull: false },
        endSeconds: { type: DataTypes.DECIMAL(10, 3), allowNull: false },
        title: { type: DataTypes.STRING(200), allowNull: true },
        caption: { type: DataTypes.TEXT, allowNull: true },
        reason: { type: DataTypes.TEXT, allowNull: true },
        status: { type: DataTypes.ENUM('suggested', 'approved', 'rendering', 'rendered', 'publishing', 'published', 'discarded', 'failed'), allowNull: false, defaultValue: 'suggested' },
        stylePlan: { type: DataTypes.JSONB, allowNull: true },
        renderProgress: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 0 },
        filePath: { type: DataTypes.STRING(1024), allowNull: true },
        fileSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
        youtubeShortId: { type: DataTypes.STRING(64), allowNull: true },
        publishedAt: { type: DataTypes.DATE, allowNull: true },
        errorMessage: { type: DataTypes.TEXT, allowNull: true },
        ...timestamps(DataTypes),
      });
    },
  },
  {
    // Configuracoes de video POR-CONTRATO (linha unica/singleton). Guarda o padrao
    // de "como analisar o conteudo" (Fase 8) — substitui o antigo prompt fixo gospel.
    name: '0005-create-video-settings',
    up: async (qi, DataTypes, schema) => {
      await qi.createTable({ tableName: 'video_settings', schema }, {
        id: uuidPk(DataTypes),
        // Instrucoes padrao de analise/resumo (dominio, publico, tom). null = usa o default do codigo.
        analysisInstructions: { type: DataTypes.TEXT, allowNull: true },
        ...timestamps(DataTypes),
      });
    },
  },
  {
    // Override por-video das instrucoes de analise (Fase 8). Tem prioridade sobre o
    // padrao do contrato para aquele video pontual.
    name: '0006-add-analysis-instructions-override-to-videos',
    up: async (qi, DataTypes, schema) => {
      await qi.addColumn(
        { tableName: 'youtube_videos', schema },
        'analysisInstructionsOverride',
        { type: DataTypes.TEXT, allowNull: true }
      );
    },
  },
  {
    // Timestamps por PALAVRA do Whisper: [{ word, start, end }] (segundos absolutos).
    // Base para legendas sincronizadas com a fala (portado do portal-iecg).
    name: '0007-add-words-to-video-transcripts',
    up: async (qi, DataTypes, schema) => {
      await qi.addColumn(
        { tableName: 'video_transcripts', schema },
        'words',
        { type: DataTypes.JSONB, allowNull: true, defaultValue: null }
      );
    },
  },
  {
    // Análise de conteúdo (Fase 13/14): CAPÍTULOS temáticos e GANCHOS pontuados,
    // gerados por IA a partir dos segmentos. 1:1 com a transcrição (como segments/words).
    //   chapters: [{ index, title, theme, startSeconds, endSeconds, summary }]
    //   hooks:    [{ startSeconds, endSeconds, quote, score, type, reason }]
    // insightsGeneratedAt: quando a análise rodou (null = ainda não gerada).
    name: '0008-add-insights-to-video-transcripts',
    up: async (qi, DataTypes, schema) => {
      await qi.addColumn(
        { tableName: 'video_transcripts', schema },
        'chapters',
        { type: DataTypes.JSONB, allowNull: true, defaultValue: null }
      );
      await qi.addColumn(
        { tableName: 'video_transcripts', schema },
        'hooks',
        { type: DataTypes.JSONB, allowNull: true, defaultValue: null }
      );
      await qi.addColumn(
        { tableName: 'video_transcripts', schema },
        'insightsGeneratedAt',
        { type: DataTypes.DATE, allowNull: true }
      );
    },
  },
  {
    // Ranking de emoções (Fase 18): momentos de maior carga emocional para segmentar
    // o vídeo por emoção/contexto. [{ emotion, intensity, theme, startSeconds, endSeconds, quote }].
    name: '0008b-add-emotions-to-video-transcripts',
    up: async (qi, DataTypes, schema) => {
      await qi.addColumn(
        { tableName: 'video_transcripts', schema },
        'emotions',
        { type: DataTypes.JSONB, allowNull: true, defaultValue: null }
      );
    },
  },
  {
    // Capa do recorte (Fase 17): imagem 9:16 (frame do próprio corte ou upload) usada
    // como capa/thumbnail do Reels. `coverPath` = caminho em disco (clipStorage).
    name: '0009-add-cover-to-video-clips',
    up: async (qi, DataTypes, schema) => {
      await qi.addColumn(
        { tableName: 'video_clips', schema },
        'coverPath',
        { type: DataTypes.STRING(1024), allowNull: true }
      );
      await qi.addColumn(
        { tableName: 'video_clips', schema },
        'coverUpdatedAt',
        { type: DataTypes.DATE, allowNull: true }
      );
    },
  },
  {
    // Timeline de legenda / edição dinâmica (Fase 19): estilo/animação da legenda VARIANDO
    // por trecho (para dar emoção). { tracks: [{ start, end, animation, wordScale, color, label }] }
    // (tempos ABSOLUTOS do vídeo). Gerado por IA (diretor) e/ou editado trecho a trecho.
    name: '0010-add-caption-plan-to-video-clips',
    up: async (qi, DataTypes, schema) => {
      await qi.addColumn(
        { tableName: 'video_clips', schema },
        'captionPlan',
        { type: DataTypes.JSONB, allowNull: true, defaultValue: null }
      );
    },
  },
  {
    // Índices de performance: as listas/consultas filtram muito por FK e status, mas as
    // tabelas por-tenant não tinham índice nenhum (scan sequencial). CREATE INDEX IF NOT EXISTS
    // é idempotente; cada índice nasce no schema do contrato.
    name: '0011-add-perf-indexes',
    up: async (qi, DataTypes, schema) => {
      const indexes = [
        ['video_transcripts', 'youtubeVideoId', 'vt_video'],
        ['video_transcripts', 'status', 'vt_status'],
        ['video_clips', 'youtubeVideoId', 'vc_video'],
        ['video_clips', 'status', 'vc_status'],
        ['youtube_videos', 'youtubeChannelId', 'yv_channel'],
        ['youtube_videos', 'publishedAt', 'yv_published'],
      ];
      for (const [table, column, tag] of indexes) {
        await sequelize.query(
          `CREATE INDEX IF NOT EXISTS "idx_${tag}" ON "${schema}"."${table}" ("${column}")`
        );
      }
    },
  },
  {
    // REGRAS DE PRODUÇÃO (Fase 27): controles estruturados de COMO criar os recortes
    // (estilo padrão, elementos on/off, duração/quantidade). Padrão do contrato + override
    // por vídeo. JSONB (null = usa os defaults do código).
    name: '0012-add-production-rules',
    up: async (qi, DataTypes, schema) => {
      await qi.addColumn(
        { tableName: 'video_settings', schema },
        'productionRules',
        { type: DataTypes.JSONB, allowNull: true, defaultValue: null }
      );
      await qi.addColumn(
        { tableName: 'youtube_videos', schema },
        'productionRulesOverride',
        { type: DataTypes.JSONB, allowNull: true, defaultValue: null }
      );
    },
  },
];

const META_TABLE = 'tenant_migrations_meta';

async function ensureMetaTable(schema) {
  const qi = sequelize.getQueryInterface();
  await qi.createTable(
    { tableName: META_TABLE, schema },
    {
      name: { type: Sequelize.STRING, primaryKey: true },
      ran_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.NOW },
    }
  ).catch((err) => {
    if (!/already exists/i.test(err.message)) throw err;
  });
}

async function appliedMigrations(schema) {
  const [rows] = await sequelize.query(
    `SELECT name FROM "${schema}"."${META_TABLE}"`
  );
  return new Set(rows.map((r) => r.name));
}

// Aplica todas as migrations pendentes no schema do contrato.
async function runTenantMigrations(schema) {
  await ensureMetaTable(schema);
  const done = await appliedMigrations(schema);
  const qi = sequelize.getQueryInterface();

  for (const migration of TENANT_MIGRATIONS) {
    if (done.has(migration.name)) continue;
    await migration.up(qi, Sequelize.DataTypes, schema);
    await sequelize.query(
      `INSERT INTO "${schema}"."${META_TABLE}" (name, ran_at) VALUES (:name, NOW())`,
      { replacements: { name: migration.name } }
    );
  }
  return { schema, total: TENANT_MIGRATIONS.length, applied: TENANT_MIGRATIONS.length - done.size };
}

module.exports = { TENANT_MIGRATIONS, runTenantMigrations };
