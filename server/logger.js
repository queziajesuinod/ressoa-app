/* eslint-disable no-console */

/**
 * Logger simples para os scripts de build/dev (webpack.dev.babel.js).
 * Reconstruido a partir do original do react-boilerplate; so as funcoes
 * de fato usadas foram mantidas.
 */

const chalk = require('chalk');

const divider = chalk.gray('\n-----------------------------------');

const logger = {
  // Called whenever there's an error on the server we want to print
  error: err => {
    console.error(chalk.red(err));
  },

  // Called when express.js app starts on given port w/o errors
  appStarted: (port, host, tunnelStarted) => {
    console.log(`Server started! ${chalk.green('✓')}`);

    if (tunnelStarted) {
      console.log(`Tunnel initialised ${chalk.green('✓')}`);
    }

    console.log(
      `${chalk.bold('Access URLs:')}${divider}\n  Localhost: ${chalk.magenta(
        `http://${host}:${port}`,
      )}${tunnelStarted ? `\n      Proxy: ${chalk.magenta(tunnelStarted)}` : ''}${divider}
${chalk.blue(`Press ${chalk.italic('CTRL-C')} to stop`)}`,
    );
  },
};

module.exports = logger;
