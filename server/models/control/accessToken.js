// Token de acesso do Ressoa Desktop. Guardamos so o SHA-256 (tokenHash); o token em claro
// aparece uma unica vez, na compra. paidUntil = ate quando o plano esta pago.
module.exports = (sequelize, DataTypes) => {
  const AccessToken = sequelize.define(
    'AccessToken',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true, field: 'token_hash' },
      planId: { type: DataTypes.UUID, allowNull: false, field: 'plan_id' },
      status: { type: DataTypes.ENUM('active', 'blocked'), allowNull: false, defaultValue: 'active' },
      paidUntil: { type: DataTypes.DATE, allowNull: false, field: 'paid_until' },
      customerEmail: { type: DataTypes.STRING, allowNull: true, field: 'customer_email', validate: { isEmail: true } },
      customerName: { type: DataTypes.STRING, allowNull: true, field: 'customer_name' },
      note: { type: DataTypes.TEXT, allowNull: true },
    },
    { tableName: 'access_tokens', underscored: true, schema: process.env.CONTROL_SCHEMA || 'control' }
  );

  AccessToken.associate = (models) => {
    if (models.Plan) AccessToken.belongsTo(models.Plan, { foreignKey: 'planId', as: 'plan' });
    if (models.DeviceActivation) AccessToken.hasMany(models.DeviceActivation, { foreignKey: 'accessTokenId', as: 'activations' });
  };

  return AccessToken;
};
