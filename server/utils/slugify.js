// Gera slug URL-friendly (sem acentos, minusculo, hifens). Usado no SEO do transcript.
function slugify(text, { maxLength = 80 } = {}) {
  if (!text) return '';
  return String(text)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // remove acentos
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, maxLength)
    .replace(/-$/, '');
}

module.exports = { slugify };
