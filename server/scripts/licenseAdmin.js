/* eslint-disable no-console */
// Administracao dos tokens de acesso do Ressoa Desktop (ate o painel admin existir).
//
//   node server/scripts/licenseAdmin.js keygen
//   node server/scripts/licenseAdmin.js plans
//   node server/scripts/licenseAdmin.js create-token --plan pro --days 30 [--email a@b.com] [--name "Fulana"] [--note "..."]
//   node server/scripts/licenseAdmin.js list [--email a@b.com]
//   node server/scripts/licenseAdmin.js extend --id <tokenId> --days 30
//   node server/scripts/licenseAdmin.js block --id <tokenId>
//   node server/scripts/licenseAdmin.js unblock --id <tokenId>
//   node server/scripts/licenseAdmin.js devices --id <tokenId>
//   node server/scripts/licenseAdmin.js free-device --activation <activationId>
// (o .env e carregado por server/db ao abrir o banco; keygen nao precisa dele)
const { parseArgs } = require('util');
const { generateAccessToken, hashAccessToken } = require('../licensing/accessToken');
const { generateSigningKeys } = require('../licensing/license');

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 3660;

function fail(message) {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

function requireDays(raw) {
  const days = Number.parseInt(raw, 10);
  if (!Number.isInteger(days) || days < 1 || days > MAX_DAYS) fail(`--days precisa ser um inteiro entre 1 e ${MAX_DAYS}.`);
  return days;
}

function requireOption(values, name) {
  if (!values[name]) fail(`informe --${name}.`);
  return values[name];
}

function keygen() {
  const { signingKeyEnv, publicKeyPem } = generateSigningKeys();
  console.log('1) No .env do SERVIDOR (segredo — nunca no app nem no git):\n');
  console.log(`LICENSE_SIGNING_KEY=${signingKeyEnv}\n`);
  console.log('2) No desktop/package.json, em "ressoa.licensePublicKey" (publica, pode ir no app):\n');
  console.log(JSON.stringify(publicKeyPem));
}

async function withDb(fn) {
  const db = require('../db'); // eslint-disable-line global-require
  try {
    await fn(db.control);
  } finally {
    await db.sequelize.close();
  }
}

async function findToken(control, id) {
  const token = await control.AccessToken.findByPk(id, { include: [{ model: control.Plan, as: 'plan' }] });
  if (!token) fail(`token ${id} nao encontrado.`);
  return token;
}

function printToken(t) {
  const plan = t.plan ? t.plan.code : t.planId;
  console.log(`${t.id}  ${t.status.padEnd(7)}  ${plan.padEnd(8)}  pago ate ${t.paidUntil.toISOString()}  ${t.customerEmail || ''}`);
}

const COMMANDS = {
  async plans() {
    await withDb(async (control) => {
      const plans = await control.Plan.findAll({ order: [['maxDevices', 'ASC']] });
      plans.forEach((p) => console.log(`${p.code.padEnd(8)} ${p.name.padEnd(10)} computadores=${p.maxDevices} contas=${p.maxPublishAccounts} ativo=${p.active}`));
    });
  },

  async 'create-token'(values) {
    const days = requireDays(requireOption(values, 'days'));
    const planCode = requireOption(values, 'plan');
    await withDb(async (control) => {
      const plan = await control.Plan.findOne({ where: { code: planCode, active: true } });
      if (!plan) fail(`plano "${planCode}" nao existe ou esta inativo (veja: plans).`);
      const accessToken = generateAccessToken();
      const row = await control.AccessToken.create({
        tokenHash: hashAccessToken(accessToken),
        planId: plan.id,
        paidUntil: new Date(Date.now() + days * DAY_MS),
        customerEmail: values.email || null,
        customerName: values.name || null,
        note: values.note || null,
      });
      console.log(`Token criado (id ${row.id}), plano ${plan.code}, pago ate ${row.paidUntil.toISOString()}.`);
      console.log('Envie este token ao cliente. Ele NAO fica salvo e nao pode ser mostrado de novo:\n');
      console.log(`  ${accessToken}\n`);
    });
  },

  async list(values) {
    await withDb(async (control) => {
      const where = values.email ? { customerEmail: values.email } : {};
      const tokens = await control.AccessToken.findAll({
        where,
        include: [{ model: control.Plan, as: 'plan' }],
        order: [['createdAt', 'DESC']],
        limit: 200,
      });
      tokens.forEach(printToken);
    });
  },

  async extend(values) {
    const days = requireDays(requireOption(values, 'days'));
    await withDb(async (control) => {
      const token = await findToken(control, requireOption(values, 'id'));
      const base = Math.max(token.paidUntil.getTime(), Date.now());
      await token.update({ paidUntil: new Date(base + days * DAY_MS) });
      printToken(token);
    });
  },

  async block(values) {
    await withDb(async (control) => {
      const token = await findToken(control, requireOption(values, 'id'));
      await token.update({ status: 'blocked' });
      printToken(token);
      console.log('O app para de funcionar quando a licenca atual vencer (no maximo a tolerancia offline).');
    });
  },

  async unblock(values) {
    await withDb(async (control) => {
      const token = await findToken(control, requireOption(values, 'id'));
      await token.update({ status: 'active' });
      printToken(token);
    });
  },

  async devices(values) {
    await withDb(async (control) => {
      const token = await findToken(control, requireOption(values, 'id'));
      const rows = await control.DeviceActivation.findAll({ where: { accessTokenId: token.id }, order: [['createdAt', 'ASC']] });
      rows.forEach((d) => {
        const seen = d.lastSeenAt ? d.lastSeenAt.toISOString() : 'nunca';
        console.log(`${d.id}  ${d.status.padEnd(7)}  ${(d.platform || '?').padEnd(6)}  ${d.machineName || '(sem nome)'}  visto ${seen}`);
      });
    });
  },

  async 'free-device'(values) {
    await withDb(async (control) => {
      const id = requireOption(values, 'activation');
      const [count] = await control.DeviceActivation.update({ status: 'revoked' }, { where: { id, status: 'active' } });
      console.log(count ? 'Computador liberado.' : 'Nada mudou (ativacao inexistente ou ja liberada).');
    });
  },
};

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  if (command === 'keygen') {
    keygen();
    return;
  }
  const run = COMMANDS[command];
  if (!run) {
    console.log(`Comandos: keygen, ${Object.keys(COMMANDS).join(', ')}`);
    process.exit(command ? 1 : 0);
  }
  const { values } = parseArgs({
    args: rest,
    options: {
      plan: { type: 'string' },
      days: { type: 'string' },
      email: { type: 'string' },
      name: { type: 'string' },
      note: { type: 'string' },
      id: { type: 'string' },
      activation: { type: 'string' },
    },
    strict: true,
  });
  await run(values);
}

main().catch((err) => fail(err.message));
