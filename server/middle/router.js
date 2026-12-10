const fs = require('fs');
const path = require('path');
const Router = require('koa-router');
const send = require('koa-send');
const readTpl = require('../lib/readTpl');
const now = require('licia/now');
const pairs = require('licia/pairs');
const reverse = require('licia/reverse');
const map = require('licia/map');
const ms = require('licia/ms');
const rtrim = require('licia/rtrim');

const pkg = require('../../package.json');
const proxy = require('../lib/proxy');

const maxAge = ms('2h');

module.exports = function (channelManager, domain, cdn, basePath) {
  const router = new Router();

  router.get(basePath, async ctx => {
    const tpl = await readTpl('index');
    ctx.body = tpl({
      domain,
      basePath,
      version: pkg.version,
    });
  });

  router.all(`${basePath}proxy`, async ctx => {
    await proxy(ctx, ctx.query.url);
  });

  if (cdn) cdn = rtrim(cdn, '/');
  const dockScript = `${basePath}redux-dock.js`;

  router.get(`${basePath}redux-dock.js`, async ctx => {
    await send(ctx, 'redux-dock.js', {
      root: path.resolve(__dirname, '../assets'),
      maxAge: 0,
    });
  });

  router.get(`${basePath}front_end/chii_app.html`, async ctx => {
    if (cdn) {
      const tpl = await readTpl('chii_app');
      ctx.type = 'html';
      ctx.body = tpl({ cdn, dockScript });
      return;
    }

    const file = path.resolve(__dirname, '../../public/front_end/chii_app.html');
    let html;
    try {
      html = await fs.promises.readFile(file, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        ctx.status = 404;
        return;
      }
      throw error;
    }
    if (html.indexOf('redux-dock.js') === -1) {
      const tag = `<script src="${dockScript}"></script>`;
      html =
        html.indexOf('</body>') === -1
          ? html + tag
          : html.replace('</body>', `${tag}</body>`);
    }
    ctx.type = 'html';
    ctx.body = html;
  });

  let timestamp = now();
  router.get(`${basePath}timestamp`, ctx => {
    ctx.body = timestamp;
  });
  channelManager.on('target_changed', () => (timestamp = now()));

  router.get(`${basePath}targets`, ctx => {
    const targets = reverse(
      map(pairs(channelManager.getTargets()), item => {
        const ret = {
          id: item[0],
          ...item[1],
        };
        delete ret.channel;
        return ret;
      })
    );

    ctx.body = {
      targets,
    };
  });

  function createStatic(prefix, folder) {
    router.get(`${basePath}${prefix}/:staticPath(.*)`, async ctx => {
      await send(ctx, ctx.path.slice(basePath.length + prefix.length), {
        root: path.resolve(__dirname, `../..${folder}`),
        maxAge,
      });
    });
  }

  function createStaticFile(file) {
    router.get(`${basePath}${file}`, async ctx => {
      await send(ctx, file, {
        root: path.resolve(__dirname, '../../public'),
        maxAge,
      });
    });
  }

  createStatic('front_end', '/public/front_end');
  createStatic('test', '/test');
  router.get(`${basePath}target.js`, async ctx => {
    ctx.set('Cache-Control', 'no-store');
    await send(ctx, 'target.js', {
      root: path.resolve(__dirname, '../../public'),
      maxAge: 0,
    });
  });
  createStaticFile('index.js');

  return router.routes();
};
