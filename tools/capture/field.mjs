// node tools/capture/field.mjs [before|after] [http://127.0.0.1:5173/] [art,world,game]
// 실제 게임과 같은 모델·렌더러를 쓰는 고정 시점 비교용. 브라우저 임시 프로필만 사용한다.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';

const [, , tag = 'after', url = 'http://127.0.0.1:5173/', scenes = 'art,world,game'] = process.argv;
const dir = 'output/playwright';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({ channel: 'chrome', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error' || /missing|unknown material|WebGL: INVALID/.test(m.text())) errors.push(m.text()); });
page.on('response', r => { if (r.status() >= 400) errors.push(r.status() + ' ' + r.url()); });
const open = async params => {
  await page.goto(new URL('?' + params, url).href);
  await page.waitForFunction(() => window.__ready && window.__dev, null, { timeout: 45000 });
  await page.waitForTimeout(500);
};
const shot = async name => {
  await page.waitForTimeout(230);
  await page.screenshot({ path: dir + '/field-' + tag + '-' + name + '.png', timeout: 60000 });
  console.log(name, await page.evaluate(() => { const { calls, tris, programs } = window.__perf(); return { calls, tris, programs }; }));
};
const measure = async () => console.log(await page.evaluate(async () => {
  const times = [];
  for (let i = 0; i <= 120; i++) times.push(await new Promise(requestAnimationFrame));
  const dt = times.slice(1).map((t,i) => t-times[i]).sort((a,b) => a-b);
  return { fps: Math.round(120000/(times.at(-1)-times[0])), p95: dt[113].toFixed(1) };
}));
try {
  if (scenes.includes('art')) {
    await open('scene=art&dist=17&pitch=32&x=-5&z=-5');
    await shot('art');
    await measure();
    await page.evaluate(() => {
      const { cam, store, player } = window.__dev;
      store.count = 1;
      player.root.visible = false;
      cam(-9, -7, 9, 18, 7.5);
    });
    await shot('guardian');
    for (const [name, ids] of [['swarm', ['dartling', 'shardling', 'geode']], ['keepers', ['bulwark', 'warden']], ['spirits', ['wisp', 'hexwisp', 'bloomwisp']]]) {
      await page.evaluate(ids => {
        const { store, enemyR, cam, tod } = window.__dev;
        tod('noon');
        store.count = ids.length;
        ids.forEach((id, k) => {
          const type = enemyR.types.findIndex(t => t.id === id);
          const t = enemyR.types[type];
          const g = t.mesh.geometry;
          g.computeBoundingBox();
          const { min, max } = g.boundingBox;
          store.type[k] = type;
          store.radius[k] = 0;
          store.scale[k] = 2.4 / Math.max(t.height, max.x-min.x);
          store.yaw[k] = -0.39;
          store.x[k] = (k - (ids.length - 1) / 2)*3.2;
          store.z[k] = -2;
          store.y[k] = -min.y * store.scale[k] + (t.hover ? 0.24 : 0.06);
        });
        cam(0, -0.7, 0, 19, ids.length === 2 ? 7 : 9);
      }, ids);
      await shot(name);
    }
    await page.evaluate(() => {
      const { store, enemyR, cam, tod } = window.__dev;
      tod('noon');
      store.count = enemyR.types.length;
      const ordered = enemyR.types.map((t,i) => {
        const g = t.mesh.geometry;
        g.computeBoundingBox();
        const { min, max } = g.boundingBox;
        return { i, h: Math.max(t.height, (max.x-min.x)*0.67), bottom: min.y, hover: t.hover };
      }).sort((a,b) => b.h-a.h);
      ordered.forEach(({ i, h, bottom, hover }, k) => {
        store.type[k] = i;
        store.radius[k] = 0;
        store.scale[k] = 1.65 / h;
        store.yaw[k] = -0.18;
        store.x[k] = (k%6 - 2.5)*3.1;
        store.z[k] = -5 + Math.floor(k/6)*3.7;
        store.y[k] = -bottom * store.scale[k] + (hover ? 0.24 : 0.06);
      });
      cam(0, 0.7, 0, 33, 18.5);
    });
    await shot('bestiary');
    await page.evaluate(() => {
      const { store, cam } = window.__dev;
      store.wet[0] = store.burn[3] = store.frozen[4] = store.poison[7] = store.chill[10] = store.shock[13] = store.curse[15] = 1;
      store.elite[17] = 1;
      cam(0,0.7,0,33,18.5);
    });
    await shot('status');
    await page.evaluate(() => {
      const { store, enemyR, cam, tod } = window.__dev;
      const boss = enemyR.types.findIndex(t => t.id === 'shatteredGuardian');
      store.count = 1;
      store.type[0] = boss; store.wet[0] = 0;
      store.scale[0] = 1; store.x[0] = 0; store.y[0] = enemyR.types[boss].hover; store.z[0] = 0;
      tod('dusk'); cam(0, -1, -12, 25, 19.5);
    });
    await shot('boss');
  }
  if (scenes.includes('world')) {
    await open('scene=world&seed=echo&weather=clear&tod=noon');
    const props = await page.evaluate(() => {
      const { world } = window.__dev;
      return Object.fromEntries(world.props.map(p => [p.module, p]));
    });
    await shot('wilds');
    for (const [name, re, d, pitch] of [['gate', /^RingGate/, 26, 36], ['vault', /^Chest/, 7, 29], ['seal', /^SealDevice/, 14, 28], ['crystal', /^Crystal_L/, 14, 32], ['ruin', /^(Arch_|Colonnade_|Pillar_[ABC])/, 15, 23]]) {
      const p = props[Object.keys(props).find(k => re.test(k))];
      if (!p) continue;
      await page.evaluate(([p, d, pitch]) => {
        window.__dev.player.root.visible = false;
        const yaw = p.module.startsWith('Chest') ? p.rotY : p.module.startsWith('RingGate') ? p.rotY + Math.PI : 0;
        window.__dev.cam(p.x, p.z + 2*Math.cos(yaw), yaw*180/Math.PI, pitch, d);
      }, [p, d, pitch]);
      await shot(name);
    }
    for (const kind of ['heatVent','sporePod','dryBrush','puddle','manaConduit']) {
      const found = await page.evaluate(k => {
        const { world, cam } = window.__dev;
        const p = world.envObjects.find(o => o.kind === k && o.r < 3.1);
        if (p) cam(p.x, p.z + 2.9, 0, 35, 7.5);
        return !!p;
      },kind);
      if (found) await shot(kind);
      if (found && ['sporePod','dryBrush','heatVent'].includes(kind)) {
        await page.evaluate(k => {
          const { world, cam } = window.__dev;
          const p = world.envObjects.find(o => o.kind === k && o.r < 3.1);
          cam(p.x, p.z + (k === 'sporePod' ? 3.08 : 3.26), 0, 36, k === 'heatVent' ? 2.1 : 1.7);
        },kind);
        await shot(kind+'Detail');
      }
    }
    await page.evaluate(() => {
      const { world, cam, tod } = window.__dev;
      const core = world.pois.find(p => p.kind === 'core');
      tod('dusk'); cam(core.x, core.z+1.5, 12, 39, 36);
    });
    await shot('core');
    await page.evaluate(() => {
      const { world, cam, tod, weather } = window.__dev;
      const seal = world.pois.find(p => p.kind === 'seal');
      tod('blueNight'); weather('rain'); cam(seal.x,seal.z+2,0,36,16);
    });
    await page.waitForTimeout(900);
    await shot('night');
  }
  if (scenes.includes('crowd')) {
    await open('scene=art&enemies=180&dist=25&quality=low&weather=rain&x=0&z=0');
    await shot('crowd');
    await measure();
  }
  if (scenes.includes('game')) {
    await open('run=1&dev=1&seed=echo&mute=1&god=1&auto=1');
    await page.waitForFunction(() => window.__dev?.sim?.time > 6, null, { timeout: 65000 });
    await shot('combat');
    await measure();
    await page.waitForFunction(() => window.__dev?.sim?.time > 15, null, { timeout: 60000 });
    await shot('encounter');
    await page.evaluate(() => {
      const { sim, stage } = window.__dev;
      stage.view.details.group.traverse(o => {
        if (!o.geometry) return;
        for (const name of ['position','normal']) {
          const data = o.geometry.getAttribute(name);
          if (!data || !data.array.every(Number.isFinite)) throw Error(o.name+' '+name+' 데이터 오류');
        }
      });
      const pod = sim.ctx.env.objs.find(o => o.kind === 'sporePod');
      const cluster = stage.view.details.group.getObjectByName('field-sporePod');
      if (!cluster || !pod) throw Error('포자낭 누락');
      stage.view.details.update(sim);
      const count = cluster.count;
      const remaining = pod.consumed;
      pod.consumed = 2;
      stage.view.details.update(sim);
      if (cluster.count !== count-1) throw Error('소모 후 표시 오류');
      pod.consumed = remaining;
      stage.view.details.update(sim);
      if (cluster.count !== count) throw Error('재생 후 표시 오류');
    });
  }
} finally {
  await browser.close();
  if (errors.length) { console.error(errors.slice(0,8)); process.exitCode = 1; }
}
