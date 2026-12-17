'use strict';

// Ressoa Desktop (Fase 2b): registro de cada uso de IA feito pelo app (transcrição, sugestão de
// cortes). Ainda NÃO desconta créditos — é a base para ligar a cobrança quando as regras de
// créditos forem definidas (docs/PLANO-DESKTOP.md, "Créditos de IA").
const CONTROL_SCHEMA = process.env.CONTROL_SCHEMA || 'control';

module.exports = {
  async up(queryInterface, Sequelize) {
    const schema = CONTROL_SCHEMA;
    await queryInterface.createTable(
      { tableName: 'ai_usage', schema },
      {
        id: { type: Sequelize.UUID, defaultValue: Sequelize.literal('gen_random_uuid()'), primaryKey: true },
        access_token_id: {
          type: Sequelize.UUID,
          allowNull: false,
          references: { model: { tableName: 'access_tokens', schema }, key: 'id' },
          onDelete: 'CASCADE',
        },
        activation_id: {
          type: Sequelize.UUID,
          allowNull: true,
          references: { model: { tableName: 'device_activations', schema }, key: 'id' },
          onDelete: 'SET NULL',
        },
        action: { type: Sequelize.STRING(40), allowNull: false },
        provider: { type: Sequelize.STRING(40), allowNull: true },
        // Medida do uso: segundos de áudio (transcrição) ou nº de segmentos enviados (sugestão).
        units: { type: Sequelize.DECIMAL(12, 3), allowNull: false, defaultValue: 0 },
        unit: { type: Sequelize.STRING(20), allowNull: false },
        status: { type: Sequelize.ENUM('ok', 'error'), allowNull: false },
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn('NOW') },
      }
    );
    await queryInterface.addIndex({ tableName: 'ai_usage', schema }, ['access_token_id', 'created_at'], {
      name: 'ai_usage_token_created_idx',
    });
  },

  async down(queryInterface) {
    const schema = CONTROL_SCHEMA;
    await queryInterface.dropTable({ tableName: 'ai_usage', schema });
    await queryInterface.sequelize.query(`DROP TYPE IF EXISTS "${schema}"."enum_ai_usage_status"`);
  },
};
