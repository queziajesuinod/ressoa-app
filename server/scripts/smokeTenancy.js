/* eslint-disable no-console */
require('dotenv').config();
const { sequelize, Sequelize } = require('../db');
const { schemaForTenant, provisionTenantSchema, dropTenantSchema } = require('../db/tenancy');

// Prova, ponta-a-ponta, que dois contratos ficam ISOLADOS em schemas diferentes.
// Roda: npm run smoke:tenancy  (precisa de um Postgres acessivel via .env)
async function main() {
  await sequelize.authenticate();
  console.log('[smoke] conectado ao Postgres');

  const A = schemaForTenant('Contrato Alfa!');   // -> t_contrato_alfa
  const B = schemaForTenant('Contrato Beta 2');  // -> t_contrato_beta_2
  console.log('[smoke] schemas:', A, '|', B);

  const qi = sequelize.getQueryInterface();

  for (const schema of [A, B]) {
    await provisionTenantSchema(schema);
    // tabela de exemplo dentro do schema do contrato (simula youtube_videos)
    await qi.createTable(
      { tableName: 'demo_videos', schema },
      {
        id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
        title: { type: Sequelize.STRING },
      }
    ).catch((e) => { if (!/already exists/i.test(e.message)) throw e; });
  }

  // Cada contrato insere um dado diferente
  await sequelize.query(`INSERT INTO "${A}"."demo_videos" (title) VALUES ('video do ALFA')`);
  await sequelize.query(`INSERT INTO "${B}"."demo_videos" (title) VALUES ('video do BETA')`);

  const [alfa] = await sequelize.query(`SELECT title FROM "${A}"."demo_videos"`);
  const [beta] = await sequelize.query(`SELECT title FROM "${B}"."demo_videos"`);

  console.log('[smoke] ALFA ve:', alfa.map((r) => r.title));
  console.log('[smoke] BETA ve:', beta.map((r) => r.title));

  const isolated =
    alfa.length === 1 && beta.length === 1 &&
    alfa[0].title === 'video do ALFA' && beta[0].title === 'video do BETA';

  // Limpa
  await dropTenantSchema(A);
  await dropTenantSchema(B);
  console.log('[smoke] schemas removidos');

  if (!isolated) throw new Error('FALHOU: dados vazaram entre contratos!');
  console.log('\n✅ ISOLAMENTO OK: cada contrato so enxerga o proprio schema.');
  await sequelize.close();
}

main().catch((err) => {
  console.error('❌ smoke falhou:', err.message);
  process.exit(1);
});
