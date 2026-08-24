// User = login self-service. Vive no schema de controle. A senha e hash bcrypt.
// Um user pode estar vinculado a 1+ contratos via UserTenant.
module.exports = (sequelize, DataTypes) => {
  const User = sequelize.define(
    'User',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      email: { type: DataTypes.STRING, allowNull: false, unique: true, validate: { isEmail: true } },
      passwordHash: { type: DataTypes.STRING, allowNull: false, field: 'password_hash' },
      name: { type: DataTypes.STRING, allowNull: true },
      active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    { tableName: 'users', underscored: true, schema: process.env.CONTROL_SCHEMA || 'control' }
  );

  User.associate = (models) => {
    if (models.UserTenant) User.hasMany(models.UserTenant, { foreignKey: 'userId' });
  };

  return User;
};
