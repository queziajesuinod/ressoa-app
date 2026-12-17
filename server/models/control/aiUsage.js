// Uso de IA feito pelo Ressoa Desktop (transcrição, sugestão de cortes). Base para os créditos.
module.exports = (sequelize, DataTypes) => {
  const AiUsage = sequelize.define(
    'AiUsage',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      accessTokenId: { type: DataTypes.UUID, allowNull: false, field: 'access_token_id' },
      activationId: { type: DataTypes.UUID, allowNull: true, field: 'activation_id' },
      action: { type: DataTypes.STRING(40), allowNull: false },
      provider: { type: DataTypes.STRING(40), allowNull: true },
      units: { type: DataTypes.DECIMAL(12, 3), allowNull: false, defaultValue: 0 },
      unit: { type: DataTypes.STRING(20), allowNull: false },
      status: { type: DataTypes.ENUM('ok', 'error'), allowNull: false },
    },
    {
      tableName: 'ai_usage',
      underscored: true,
      updatedAt: false,
      schema: process.env.CONTROL_SCHEMA || 'control',
    }
  );
  return AiUsage;
};
