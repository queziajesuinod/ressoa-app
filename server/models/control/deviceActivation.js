// Computador ativado num token de acesso. machineId = SHA-256 do ID da maquina (calculado
// pelo app); nunca o ID bruto. status 'revoked' libera a vaga do plano.
module.exports = (sequelize, DataTypes) => {
  const DeviceActivation = sequelize.define(
    'DeviceActivation',
    {
      id: { type: DataTypes.UUID, defaultValue: DataTypes.UUIDV4, primaryKey: true },
      accessTokenId: { type: DataTypes.UUID, allowNull: false, field: 'access_token_id' },
      machineId: { type: DataTypes.STRING(64), allowNull: false, field: 'machine_id' },
      machineName: { type: DataTypes.STRING(120), allowNull: true, field: 'machine_name' },
      platform: { type: DataTypes.STRING(20), allowNull: true },
      appVersion: { type: DataTypes.STRING(40), allowNull: true, field: 'app_version' },
      status: { type: DataTypes.ENUM('active', 'revoked'), allowNull: false, defaultValue: 'active' },
      lastSeenAt: { type: DataTypes.DATE, allowNull: true, field: 'last_seen_at' },
    },
    { tableName: 'device_activations', underscored: true, schema: process.env.CONTROL_SCHEMA || 'control' }
  );

  DeviceActivation.associate = (models) => {
    if (models.AccessToken) DeviceActivation.belongsTo(models.AccessToken, { foreignKey: 'accessTokenId', as: 'accessToken' });
  };

  return DeviceActivation;
};
