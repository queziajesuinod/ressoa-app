// Vinculo usuario <-> contrato, com papel dentro do contrato.
// Permite (no futuro) um usuario acessar mais de um contrato.
module.exports = (sequelize, DataTypes) => {
  const UserTenant = sequelize.define(
    'UserTenant',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      userId: { type: DataTypes.UUID, allowNull: false, field: 'user_id' },
      tenantId: { type: DataTypes.UUID, allowNull: false, field: 'tenant_id' },
      role: {
        type: DataTypes.ENUM('owner', 'admin', 'member'),
        allowNull: false,
        defaultValue: 'owner',
      },
    },
    {
      tableName: 'user_tenants',
      underscored: true,
      schema: process.env.CONTROL_SCHEMA || 'control',
      indexes: [{ unique: true, fields: ['user_id', 'tenant_id'] }],
    }
  );

  UserTenant.associate = (models) => {
    if (models.User) UserTenant.belongsTo(models.User, { foreignKey: 'userId' });
    if (models.Tenant) UserTenant.belongsTo(models.Tenant, { foreignKey: 'tenantId' });
  };

  return UserTenant;
};
