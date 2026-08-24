// Tenant = um CONTRATO. Cada tenant tem seu proprio schema Postgres (t_<slug>)
// onde vivem os dados de video. Registro no schema de controle.
module.exports = (sequelize, DataTypes) => {
  const Tenant = sequelize.define(
    'Tenant',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      // slug -> gera o nome do schema (t_<slug>); imutavel apos criado
      slug: { type: DataTypes.STRING, allowNull: false, unique: true },
      name: { type: DataTypes.STRING, allowNull: false },
      schemaName: { type: DataTypes.STRING, allowNull: false, unique: true, field: 'schema_name' },
      status: {
        type: DataTypes.ENUM('active', 'suspended', 'provisioning'),
        allowNull: false,
        defaultValue: 'provisioning',
      },
    },
    { tableName: 'tenants', underscored: true, schema: process.env.CONTROL_SCHEMA || 'control' }
  );

  Tenant.associate = (models) => {
    if (models.UserTenant) Tenant.hasMany(models.UserTenant, { foreignKey: 'tenantId' });
  };

  return Tenant;
};
