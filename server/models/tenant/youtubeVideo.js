const { Model, DataTypes } = require('sequelize');

// Model POR-TENANT: sem schema fixo (aplicado por-request via Model.schema()).
module.exports = (sequelize) => {
  class YoutubeVideo extends Model {
    static associate(models) {
      YoutubeVideo.belongsTo(models.YoutubeChannel, { foreignKey: 'youtubeChannelId', as: 'channel' });
      YoutubeVideo.hasOne(models.VideoTranscript, { foreignKey: 'youtubeVideoId', as: 'transcript' });
      YoutubeVideo.hasMany(models.VideoClip, { foreignKey: 'youtubeVideoId', as: 'clips' });
    }
  }

  YoutubeVideo.init(
    {
      id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: DataTypes.UUIDV4 },
      youtubeChannelId: { type: DataTypes.UUID, allowNull: false },
      videoId: { type: DataTypes.STRING, allowNull: false, unique: true },
      title: { type: DataTypes.STRING(512), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      publishedAt: { type: DataTypes.DATE, allowNull: true },
      thumbnailUrl: { type: DataTypes.STRING(1024), allowNull: true },
      durationSeconds: { type: DataTypes.INTEGER, allowNull: true },
      hasCaption: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      hasManualCaption: { type: DataTypes.BOOLEAN, allowNull: true },
      hasAutoCaption: { type: DataTypes.BOOLEAN, allowNull: true },
      captionLanguages: { type: DataTypes.JSONB, allowNull: false, defaultValue: [] },
      captionCheckedAt: { type: DataTypes.DATE, allowNull: true },
      lastSyncedAt: { type: DataTypes.DATE, allowNull: true },
      ignored: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      ignoreReason: { type: DataTypes.STRING(32), allowNull: true },
      audioPath: { type: DataTypes.STRING(1024), allowNull: true },
      audioSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
      audioUploadedAt: { type: DataTypes.DATE, allowNull: true },
      // Video completo retido para gerar recortes/Shorts. Temporario ate os clips serem gerados.
      videoPath: { type: DataTypes.STRING(1024), allowNull: true },
      videoSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
      videoUploadedAt: { type: DataTypes.DATE, allowNull: true },
      // Marca que o usuario quer gerar recortes deste video (fluxo sob demanda).
      clipsRequested: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      // Override das instrucoes de analise/resumo so para este video (Fase 8).
      // Tem prioridade sobre o padrao do contrato (VideoSettings.analysisInstructions).
      analysisInstructionsOverride: { type: DataTypes.TEXT, allowNull: true },
      // Override das REGRAS DE PRODUCAO so para este video (Fase 27). Merge sobre o padrao.
      productionRulesOverride: { type: DataTypes.JSONB, allowNull: true, defaultValue: null },
    },
    {
      sequelize,
      modelName: 'YoutubeVideo',
      tableName: 'youtube_videos',
    }
  );

  return YoutubeVideo;
};
