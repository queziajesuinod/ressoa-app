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
const TENANT_MIGRATIONS = [
  // {
  //   name: '0001-create-youtube-channels',
  //   up: async (qi, DataTypes, schema) => {
  //     await qi.createTable({ tableName: 'youtube_channels', schema }, { ... });
  //   },
  // },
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
