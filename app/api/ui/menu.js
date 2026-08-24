// Menu lateral do ressoa-app. Itens sem `permission` aparecem para todos.
// (As telas de video sao adicionadas na Fase 2.)
module.exports = [
  {
    key: 'dashboard',
    name: 'Início',
    link: '/app',
    icon: 'ion-ios-home-outline',
  },
  {
    key: 'videos',
    name: 'Vídeos',
    icon: 'ion-ios-videocam-outline',
    child: [
      {
        key: 'canais',
        name: 'Canais',
        link: '/app/canais',
        icon: 'ion-logo-youtube',
      },
      {
        key: 'biblioteca',
        name: 'Biblioteca',
        link: '/app/videos',
        icon: 'ion-ios-film-outline',
      },
      {
        key: 'cortes',
        name: 'Cortes',
        link: '/app/cortes',
        icon: 'ion-ios-cut',
      },
    ],
  },
  {
    key: 'configuracoes',
    name: 'Configurações',
    link: '/app/configuracoes',
    icon: 'ion-ios-settings-outline',
  },
];
