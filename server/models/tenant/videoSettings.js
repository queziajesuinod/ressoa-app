const { Model, DataTypes } = require('sequelize');

// Model POR-TENANT: sem schema fixo (aplicado por-request via Model.schema()).
// Singleton por contrato: guarda 1 linha com as configuracoes de video (Fase 8).
module.exports = (sequelize) => {
  class VideoSettings extends Model {}

  VideoSettings.init(
    {
      id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: DataTypes.UUIDV4 },
      // Instrucoes padrao de "como analisar/resumir" o conteudo do contrato (dominio,
      // publico, tom). null = usa o default neutro do videoSummaryService.
      analysisInstructions: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      sequelize,
      modelName: 'VideoSettings',
      tableName: 'video_settings',
    }
  );

  return VideoSettings;
};
