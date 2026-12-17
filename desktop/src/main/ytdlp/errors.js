// Traduz o stderr do yt-dlp em uma mensagem acionável (pt-BR) para a pessoa usuária.

const RULES = [
  {
    test: /failed to decrypt with DPAPI|app-bound|Failed to decrypt/i,
    message: ({ platform }) => (platform === 'win32'
      ? 'O Windows não deixa ler os cookies do Chrome/Edge (criptografia do navegador). Use o Firefox logado no YouTube ou importe um arquivo cookies.txt.'
      : 'Não foi possível ler os cookies do navegador. Tente outro navegador ou importe um arquivo cookies.txt.'),
  },
  {
    test: /Could not copy .* cookie database|Permission denied.*Cookies/i,
    message: () => 'Feche o navegador escolhido (ele trava o arquivo de cookies) e tente de novo, ou use um arquivo cookies.txt.',
  },
  {
    test: /could not find .* cookies database|cookies database .* not found/i,
    message: () => 'Não achei o perfil desse navegador. Confira se ele está instalado e se você entrou no YouTube nele.',
  },
  {
    test: /confirm you.re not a bot|Sign in to confirm/i,
    message: ({ cookiesMode }) => (cookiesMode === 'none'
      ? 'O YouTube pediu confirmação de que você não é um robô. Ative os cookies do navegador onde você está logado no YouTube e tente de novo.'
      : 'O YouTube ainda pediu confirmação com esses cookies. Abra o YouTube nesse navegador, confirme que está logado e tente de novo (ou exporte um cookies.txt novo).'),
  },
  {
    test: /No supported JavaScript runtime/i,
    message: () => 'O runtime JavaScript (Deno) embutido não foi encontrado. Reinstale o app.',
  },
  {
    test: /Private video|members-only|This video is private/i,
    message: () => 'Vídeo privado ou só para membros: entre no YouTube com a conta que tem acesso e use os cookies dela.',
  },
  {
    test: /Video unavailable/i,
    message: () => 'Vídeo indisponível (removido, bloqueado na região ou link errado).',
  },
  {
    test: /HTTP Error 403/i,
    message: () => 'O YouTube recusou o download (403). Atualize o yt-dlp pelo botão "Atualizar" e, se continuar, ative os cookies.',
  },
];

/**
 * @param {string} stderr
 * @param {{ cookiesMode: string, platform: string }} ctx
 * @returns {string}
 */
function friendlyError(stderr, ctx) {
  const text = String(stderr || '');
  const rule = RULES.find((r) => r.test.test(text));
  if (rule) return rule.message(ctx);
  const tail = text.trim().split('\n').filter(Boolean).slice(-3).join('\n');
  return `Falha ao baixar o vídeo.${tail ? `\n${tail.slice(-500)}` : ''}`;
}

module.exports = { friendlyError };
