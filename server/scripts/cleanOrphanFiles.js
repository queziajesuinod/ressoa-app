/* Faxina de arquivos ÓRFÃOS (sem registro no banco) nas pastas de mídia, em TODOS os
 * contratos. Compara os arquivos em disco com os caminhos REFERENCIADOS no banco — é seguro
 * porque não adivinha o id pelo nome (áudio pode usar o videoId do YouTube OU o uuid).
 *
 * DRY-RUN por padrão (só LISTA o que removeria). Para apagar de verdade:
 *   node server/scripts/cleanOrphanFiles.js --delete
 *
 * Pastas varridas por contrato: uploads/clips|videos|audios/<schema>/.
 */
require('dotenv').config();
const fs = require('fs/promises');
const path = require('path');
const { control, sequelize } = require('../db');
const { tenantModels } = require('../db/tenancy');
const clipStorage = require('../services/clipStorageService');
const videoStorage = require('../services/videoStorageService');
const audioStorage = require('../services/audioStorageService');

const DELETE = process.argv.includes('--delete');
const norm = (p) => (process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p));

// Conjunto de caminhos VÁLIDOS (referenciados no banco) do contrato.
async function validPathsFor(schema, models) {
  const valid = new Set();
  const clips = await models.VideoClip.findAll({ attributes: ['id', 'filePath', 'coverPath'] });
  for (const c of clips) {
    // eslint-disable-next-line no-await-in-loop
    valid.add(norm(await clipStorage.clipFilePath(schema, c.id)));
    // eslint-disable-next-line no-await-in-loop
    valid.add(norm(await clipStorage.previewFilePath(schema, c.id)));
    // eslint-disable-next-line no-await-in-loop
    valid.add(norm(await clipStorage.coverFilePath(schema, c.id)));
    if (c.filePath) valid.add(norm(c.filePath));
    if (c.coverPath) valid.add(norm(c.coverPath));
  }
  const videos = await models.YoutubeVideo.findAll({ attributes: ['videoPath', 'audioPath'] });
  for (const v of videos) {
    if (v.videoPath) valid.add(norm(v.videoPath));
    if (v.audioPath) valid.add(norm(v.audioPath));
  }
  return valid;
}

async function scanDir(dir, valid, orphans) {
  let names;
  try {
    names = await fs.readdir(dir);
  } catch (_) {
    return; // pasta não existe p/ este contrato
  }
  for (const name of names) {
    const abs = path.join(dir, name);
    // eslint-disable-next-line no-await-in-loop
    const stat = await fs.stat(abs).catch(() => null);
    if (!stat || !stat.isFile()) continue;
    if (!valid.has(norm(abs))) orphans.push({ abs, size: stat.size });
  }
}

async function main() {
  const tenants = await control.Tenant.findAll({
    where: { status: ['active', 'suspended'] },
    attributes: ['slug', 'schemaName'],
  });

  let totalFiles = 0;
  let totalBytes = 0;
  for (const tenant of tenants) {
    const schema = tenant.schemaName;
    const models = tenantModels(schema);
    // eslint-disable-next-line no-await-in-loop
    const valid = await validPathsFor(schema, models);
    const orphans = [];
    const dirs = [
      clipStorage.getTenantDir(schema),
      videoStorage.getTenantDir(schema),
      audioStorage.getTenantDir(schema),
    ];
    for (const dir of dirs) {
      // eslint-disable-next-line no-await-in-loop
      await scanDir(dir, valid, orphans);
    }
    if (!orphans.length) {
      console.log(`[${tenant.slug}] ok — nenhum arquivo órfão.`);
      continue;
    }
    const bytes = orphans.reduce((a, o) => a + o.size, 0);
    console.log(`[${tenant.slug}] ${orphans.length} órfão(s), ${(bytes / 1e6).toFixed(1)} MB:`);
    for (const o of orphans) {
      console.log(`   ${DELETE ? 'APAGANDO' : 'órfão'}: ${o.abs} (${(o.size / 1e6).toFixed(2)} MB)`);
      if (DELETE) {
        // eslint-disable-next-line no-await-in-loop
        await fs.unlink(o.abs).catch((e) => console.error(`   ! falhou: ${e.message}`));
      }
    }
    totalFiles += orphans.length;
    totalBytes += bytes;
  }

  console.log('\n──────────────────────────────');
  console.log(`${DELETE ? 'Apagados' : 'Órfãos encontrados'}: ${totalFiles} arquivo(s), ${(totalBytes / 1e6).toFixed(1)} MB.`);
  if (!DELETE && totalFiles > 0) {
    console.log('Isto foi um DRY-RUN (nada foi apagado). Para apagar de verdade:');
    console.log('   node server/scripts/cleanOrphanFiles.js --delete');
  }
  await sequelize.close().catch(() => {});
}

main().catch((e) => { console.error('FAXINA FALHOU:', e.message); process.exit(1); });
