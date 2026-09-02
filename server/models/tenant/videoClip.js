const { Model, DataTypes } = require('sequelize');

const STATUS_VALUES = [
  'suggested', 'approved', 'rendering', 'rendered', 'publishing', 'published', 'discarded', 'failed',
];

// Model POR-TENANT: sem schema fixo (aplicado por-request via Model.schema()).
module.exports = (sequelize) => {
  class VideoClip extends Model {
    static associate(models) {
      VideoClip.belongsTo(models.YoutubeVideo, { foreignKey: 'youtubeVideoId', as: 'video' });
    }
  }

  VideoClip.init(
    {
      id: { type: DataTypes.UUID, primaryKey: true, allowNull: false, defaultValue: DataTypes.UUIDV4 },
      youtubeVideoId: { type: DataTypes.UUID, allowNull: false },
      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      startSeconds: { type: DataTypes.DECIMAL(10, 3), allowNull: false },
      endSeconds: { type: DataTypes.DECIMAL(10, 3), allowNull: false },
      title: { type: DataTypes.STRING(200), allowNull: true },
      caption: { type: DataTypes.TEXT, allowNull: true },
      reason: { type: DataTypes.TEXT, allowNull: true },
      status: { type: DataTypes.ENUM(...STATUS_VALUES), allowNull: false, defaultValue: 'suggested' },
      // Plano de estilo da legenda (diretor de arte via IA): fonte, cores, animacao, keywords.
      stylePlan: { type: DataTypes.JSONB, allowNull: true },
      // Timeline de legenda (Fase 19): estilo/animação VARIANDO por trecho (edição dinâmica /
      // diretor de IA). { tracks: [{ start, end, animation, wordScale, color, label }] } absoluto.
      captionPlan: { type: DataTypes.JSONB, allowNull: true },
      renderProgress: { type: DataTypes.INTEGER, allowNull: true, defaultValue: 0 },
      // Capa do Reels (Fase 17): PNG/JPG 9:16 em disco (frame do corte ou upload).
      coverPath: { type: DataTypes.STRING(1024), allowNull: true },
      coverUpdatedAt: { type: DataTypes.DATE, allowNull: true },
      filePath: { type: DataTypes.STRING(1024), allowNull: true },
      fileSizeBytes: { type: DataTypes.BIGINT, allowNull: true },
      youtubeShortId: { type: DataTypes.STRING(64), allowNull: true },
      publishedAt: { type: DataTypes.DATE, allowNull: true },
      errorMessage: { type: DataTypes.TEXT, allowNull: true },
    },
    {
      sequelize,
      modelName: 'VideoClip',
      tableName: 'video_clips',
    }
  );

  VideoClip.STATUS = STATUS_VALUES;

  return VideoClip;
};
