/* eslint-disable global-require */
// Serve o frontend React (Enlite). Em dev usa webpack-hot-middleware; em prod
// serve o build estatico. Ambos ignoram /api/ (rotas do backend).
module.exports = (app, options) => {
  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const addProdMiddlewares = require('./addProdMiddlewares');
    addProdMiddlewares(app, options);
  } else {
    const webpackConfig = require('../../internals/webpack/webpack.dev.babel');
    const addDevMiddlewares = require('./addDevMiddlewares');
    addDevMiddlewares(app, webpackConfig);
  }
  return app;
};
