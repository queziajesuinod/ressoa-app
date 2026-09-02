const emailService = require('./emailService');

// Nome da aplicacao nos e-mails (mesma env do remetente).
const APP_NAME = () => process.env.SMTP_FROM_NAME || 'Ressoa';

function resolveLoginUrl() {
  const base = (process.env.APP_BASE_URL || process.env.PUBLIC_BASE_URL || process.env.FRONTEND_URL || '')
    .trim()
    .replace(/\/$/, '');
  if (!base) return '';
  return `${base}/login`;
}

function escapeHtml(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function infoRow(label, value) {
  if (value === null || value === undefined || value === '') return '';
  return `<tr>
      <td style="padding:8px 0;color:#888;font-size:12px;text-transform:uppercase;letter-spacing:1px;width:130px;vertical-align:top;">${escapeHtml(label)}</td>
      <td style="padding:8px 0;color:#111;font-size:14px;font-weight:600;">${escapeHtml(value)}</td>
    </tr>`;
}

function buildResetHtml({
  appName, name, email, password, loginUrl,
}) {
  const intro = `Você solicitou a redefinição da sua senha no ${appName}. Use a senha temporária abaixo para entrar e, em seguida, altere-a no seu perfil.`;

  const passwordBlock = `<tr><td colspan="2" style="padding:16px 0 0;">
      <div style="background:#f2f6ff;border:1px solid #cddcff;border-radius:8px;padding:14px 16px;">
        <p style="margin:0 0 4px;color:#888;font-size:11px;text-transform:uppercase;letter-spacing:1px;">Senha temporária</p>
        <p style="margin:0;color:#111;font-size:18px;font-weight:700;font-family:'Courier New',monospace;letter-spacing:1px;">${escapeHtml(password)}</p>
      </div>
    </td></tr>`;

  const loginButton = loginUrl
    ? `<tr><td style="padding:24px 32px 8px;text-align:center;">
          <a href="${escapeHtml(loginUrl)}" style="display:inline-block;background:#1a1a2e;color:#ffffff;text-decoration:none;font-size:14px;font-weight:700;padding:12px 28px;border-radius:8px;">Acessar</a>
        </td></tr>`
    : '';

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f4f4f4;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f4;padding:30px 0;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:12px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.12);">
        <tr><td style="background:#1a1a2e;padding:24px 32px;text-align:center;">
          <p style="margin:0;color:#8ab4ff;font-size:11px;letter-spacing:3px;text-transform:uppercase;font-weight:700;">${escapeHtml(appName)}</p>
          <p style="margin:6px 0 0;color:#ffffff;font-size:22px;font-weight:700;">Senha redefinida</p>
        </td></tr>
        <tr><td style="padding:24px 32px 8px;">
          <p style="margin:0 0 18px;color:#444;font-size:14px;line-height:1.5;">${escapeHtml(intro)}</p>
          <table width="100%" cellpadding="0" cellspacing="0">
            ${infoRow('Nome', name)}
            ${infoRow('E-mail', email)}
            ${passwordBlock}
          </table>
        </td></tr>
        ${loginButton}
        <tr><td style="padding:24px 32px;border-top:1px solid #eee;">
          <p style="margin:0;color:#999;font-size:11px;line-height:1.5;">Por segurança, não compartilhe esta senha. Este é um e-mail automático do ${escapeHtml(appName)}.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

/**
 * Envia o e-mail de redefinicao de senha com a senha temporaria gerada.
 * NUNCA lanca: falhas de envio sao logadas e devolvidas como { sent:false }.
 */
async function sendPasswordResetEmail(user, password) {
  try {
    if (!user || !user.email) return { sent: false, reason: 'sem-email' };
    if (!emailService.isConfigured()) {
      console.warn('[userAccountEmail] SMTP nao configurado; e-mail de redefinicao nao enviado');
      return { sent: false, reason: 'smtp-nao-configurado' };
    }

    const appName = APP_NAME();
    const loginUrl = resolveLoginUrl();
    const html = buildResetHtml({
      appName, name: user.name, email: user.email, password, loginUrl,
    });
    const text = [
      `Você solicitou a redefinição da sua senha no ${appName}. Use a senha temporária abaixo para entrar e depois altere-a.`,
      '',
      user.name ? `Nome: ${user.name}` : '',
      `E-mail: ${user.email}`,
      `Senha temporária: ${password}`,
      loginUrl ? `\nAcesse: ${loginUrl}` : '',
    ].filter((line) => line !== '').join('\n');

    const info = await emailService.sendMail({
      to: user.email,
      subject: `${appName} - Redefinição de senha`,
      html,
      text,
    });
    console.log(`[userAccountEmail] e-mail de redefinicao enviado para ${user.email} — messageId=${info.messageId}`);
    return { sent: true, messageId: info.messageId, accepted: info.accepted };
  } catch (error) {
    console.error('[userAccountEmail] falha ao enviar e-mail de redefinicao:', error.message);
    return { sent: false, reason: 'erro', error: error.message };
  }
}

module.exports = { sendPasswordResetEmail };
