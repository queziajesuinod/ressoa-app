// Seletor do motor de transcricao. WHISPER_ENGINE decide o provider em runtime:
//   api   (default) -> whisperApiProvider  (cloud, sem infra local)
//   local            -> whisperLocalProvider (python + faster-whisper)
// Ambos expoem o MESMO contrato:
//   transcribeAudioFile(audioPath, { languageHint, onProgress }) ->
//     { text, language, duration, segments: [{ start, end, text }] }
//   killActiveTranscription() -> boolean
const apiProvider = require('./whisperApiProvider');
const localProvider = require('./whisperLocalProvider');

function getEngine() {
  return (process.env.WHISPER_ENGINE || 'api').toLowerCase();
}

function getProvider() {
  return getEngine() === 'local' ? localProvider : apiProvider;
}

async function transcribeAudioFile(audioPath, opts = {}) {
  return getProvider().transcribeAudioFile(audioPath, opts);
}

function killActiveTranscription() {
  return getProvider().killActiveTranscription();
}

module.exports = { getEngine, transcribeAudioFile, killActiveTranscription };
