// Nomes dos binários oficiais nas releases de https://github.com/yt-dlp/yt-dlp.

const ASSETS = {
  'win32:x64': 'yt-dlp.exe',
  'win32:ia32': 'yt-dlp_x86.exe',
  'win32:arm64': 'yt-dlp_arm64.exe',
  'darwin:x64': 'yt-dlp_macos',
  'darwin:arm64': 'yt-dlp_macos', // binário universal
  'linux:x64': 'yt-dlp_linux',
  'linux:arm64': 'yt-dlp_linux_aarch64',
};

/**
 * @param {string} platform process.platform
 * @param {string} arch process.arch
 * @returns {string}
 */
function ytDlpAssetName(platform, arch) {
  const name = ASSETS[`${platform}:${arch}`];
  if (!name) throw new Error(`Plataforma não suportada pelo yt-dlp: ${platform}/${arch}`);
  return name;
}

/**
 * Lê o arquivo SHA2-256SUMS ("<hash>  <arquivo>" por linha).
 * @param {string} text
 * @returns {Map<string, string>} arquivo -> hash (hex minúsculo)
 */
function parseSha256Sums(text) {
  const entries = String(text || '')
    .split('\n')
    .map((l) => l.trim().split(/\s+/))
    .filter((parts) => parts.length === 2 && parts[0] && parts[1])
    .map(([hash, file]) => [file, hash.toLowerCase()]);
  return new Map(entries);
}

module.exports = { ytDlpAssetName, parseSha256Sums };
