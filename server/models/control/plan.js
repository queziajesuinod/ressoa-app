// Plano vendido do Ressoa Desktop: define os limites liberados pelo token de acesso.
module.exports = (sequelize, DataTypes) => {
  const Plan = sequelize.define(
    'Plan',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      code: { type: DataTypes.STRING(40), allowNull: false, unique: true },
      name: { type: DataTypes.STRING, allowNull: false },
      maxDevices: { type: DataTypes.INTEGER, allowNull: false, field: 'max_devices', validate: { min: 1 } },
      maxPublishAccounts: { type: DataTypes.INTEGER, allowNull: false, field: 'max_publish_accounts', validate: { min: 0 } },
      monthlyCredits: { type: DataTypes.INTEGER, allowNull: true, field: 'monthly_credits' },
      active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    { tableName: 'plans', underscored: true, schema: process.env.CONTROL_SCHEMA || 'control' }
  );

  Plan.associate = (models) => {
    if (models.AccessToken) Plan.hasMany(models.AccessToken, { foreignKey: 'planId' });
  };

  return Plan;
};
