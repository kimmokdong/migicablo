// 개발 서버에서 독립된 임시 브라우저 저장소로 성역과 모험 간 왕복을 검사한다.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const dir = 'output/playwright';
mkdirSync(dir, { recursive: true });
const browser = await chromium.launch({channel: 'chrome', headless:true, args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist','--mute-audio']});
try {
  const buildings=process.argv.includes('--buildings');
  const page=await browser.newPage({viewport:{width:1280,height:720},deviceScaleFactor:buildings?1.5:1});
  page.setDefaultTimeout(60000);
  const errors=[];
  page.on('pageerror', e=>{console.error(e);errors.push(e.message);});
  page.on('console', m=>{if(m.type()==='error'){console.error(m.text());errors.push(m.text());}});
  const screen=async id=>{
    await page.waitForFunction(id=>window.__dev?.ui.screen===id,id,{timeout:35000});
    await page.waitForTimeout(250);
    console.log(id);
  };
  const press=key=>page.keyboard.press(key);
  const ornaments=()=>page.locator('.fit-panel:visible header .fit-link').click();
  const exitOrnaments=async()=>{await press('Escape');await press('Escape');await press('Escape');};
  const snap=name=>page.screenshot({path:dir+'/sanctuary-'+name+'.png'});
  const start=async(title='title')=>{
    await page.waitForFunction(()=>window.__ready,null,{timeout:60000});
    await screen('title');
    await page.waitForTimeout(1100);
    await snap(title);
    await press('Enter');
    await page.waitForSelector('[data-screen="prologue"], [data-screen="sanctuary"]');
    if (await page.locator('.story-skip').isVisible()) await press('Escape');
    await screen('sanctuary');
    await page.waitForTimeout(2000);
  };
  const art=process.argv.includes('--art');
  await page.goto(process.argv.slice(2).find(a=>a.startsWith('http'))??'http://127.0.0.1:5173/?mute=1');
  await start(buildings?'current-title-ruins':'title');
  await snap(buildings?'current-ruins':'before');
  if(buildings) {
    const zoomIn=async()=>{
      for(let i=0;i<7;i++) await page.mouse.wheel(0,-100);
      await page.waitForTimeout(800);
    };
    const approach=async(sign,status)=>{
      const key=sign<0?'a':'d';
      await walk(key,'x',sign,6.55);
      await zoomIn();
      if(sign<0) {
        await walk('s','z',1,9.12);
        await page.waitForTimeout(500);
        await snap('current-garden-'+status);
      }
      await walk('w','z',-1,7.96);
      await walk(key,'x',sign,18.28);
      await page.waitForTimeout(750);
      await snap('current-'+(sign<0?'library':'forge')+'-'+status);
      assert.ok((await page.locator('.sanctum-use').innerText()).includes(sign<0?'대서고':'마도 공방'));
    };
    await approach(-1,'ruins');
    await page.evaluate(()=>{
      const key='arcane-ascension:v1',save=JSON.parse(localStorage.getItem(key))??{version:4,meta:{}};
      save.meta.research={health:3,damage:3,regen:3};
      localStorage.setItem(key,JSON.stringify(save));
    });
    await page.reload(); await start('current-title-restored');
    await snap('current-restored');
    await approach(-1,'restored');
    const restart=async()=>{
      await page.reload();
      await page.waitForFunction(()=>window.__ready); await screen('title');
      await press('Enter'); await screen('sanctuary');
    };
    await restart(); await approach(1,'restored');
    await restart();
    await walk('d','x',1,2.96); await walk('w','z',-1,21.42);
    await page.waitForTimeout(550);
    await snap('current-tower-restored');
    assert.match(await page.locator('.sanctum-use').innerText(),/마법사의 탑/);
    assert.deepEqual(errors,[]);
  } else if(art) {
    // 임시 브라우저에서 기본 수정, 복원된 수정, 화단과 차원의 문을 같은 구도로 비교한다.
    const preview=async name=>{
      await press('Tab'); await screen('facilities');
      await page.locator('.sanctum-panel:visible .menu-item').filter({hasText:'마도 공방'}).click(); await ornaments();
      await page.waitForTimeout(800);
      await snap(name);
      await exitOrnaments(); await screen('sanctuary');
    };
    await preview('gem');
    await page.evaluate(()=>{
      const key='arcane-ascension:v1',save=JSON.parse(localStorage.getItem(key))??{version:4,meta:{}};
      save.meta.research={health:3,damage:3,regen:3};
      localStorage.setItem(key,JSON.stringify(save));
    });
    await page.reload();
    await start('title-restored');
    await snap('restored');
    await preview('gem-restored');
    for(let i=0;i<7;i++) await page.mouse.wheel(0,-100);
    await page.waitForTimeout(850); await snap('close');
    await page.keyboard.down('a');
    await page.waitForFunction(()=>window.__dev.stage.player.root.position.x < -8.1);
    await page.keyboard.up('a');
    await page.keyboard.down('s');
    await page.waitForFunction(()=>window.__dev.stage.player.root.position.z > 8.1);
    await page.keyboard.up('s');
    await page.waitForTimeout(650); await snap('garden');
    await page.keyboard.down('d');
    await page.waitForFunction(()=>window.__dev.stage.player.root.position.x > 7.9);
    await page.keyboard.up('d');
    await page.waitForTimeout(650); await snap('portal-close');
    console.log(await page.evaluate(()=>window.__dev.engine.renderer.info.render));
    assert.deepEqual(errors,[]);
  } else {
  const markers=await page.locator('.site-marker:visible').evaluateAll(buttons=>buttons.map(b=>b.getBoundingClientRect().toJSON()));
  assert.equal(markers.length,4);
  for(const [i,a] of markers.entries()) for(const b of markers.slice(i+1)) {
    assert.ok(a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top, '성역 시설 표식 충돌');
  }
  await press('Tab');
  const facility = name => page.locator('.sanctum-panel:visible .menu-item').filter({hasText:name}).click();
  await facility('마법사의 탑');
  await screen('records');
  assert.equal(await page.locator('.rec-unlock').count(),3);
  await snap('tower');
  await press('Escape');
  await facility('마도 공방'); await ornaments();
  await page.locator('[data-ornament="moon"]').click();
  const install = page.locator('.forge-install:visible');
  assert.equal(await install.isDisabled(),true);
  await page.waitForTimeout(650);
  await snap('moon');
  await exitOrnaments(); await screen('sanctuary');
  await page.mouse.wheel(0, 100);
  await page.mouse.wheel(0, 100);
  await page.waitForTimeout(600);
  await snap('wide');
  await page.mouse.wheel(0, -100);
  await page.mouse.wheel(0, -100);
  await press('g'); await screen('research');
  await press('Escape'); await screen('sanctuary');
  await page.keyboard.down('d');
  await page.waitForFunction(()=>window.__dev.stage.player.root.position.x>8.25);
  await page.keyboard.up('d');
  await page.waitForTimeout(350);
  await snap('gate');
  await press('g'); await screen('facilities');
  await snap('menu');
  await press('Enter'); await screen('difficulty');
  await press('Enter'); await screen('briefing');
  await press('Enter'); await screen('starter');
  await press('1'); await screen('hud');
  await page.waitForTimeout(800); await snap('run');
  await press('Escape'); await screen('pause');
  await page.locator('.pause-menu .menu-item').last().click();
  await page.locator('.btn-danger:visible').last().click();
  await screen('sanctuary');
  await page.waitForTimeout(1300);
  await snap('return');
  await press('Tab'); await screen('facilities'); await snap('shortcuts');
  await press('Escape'); await screen('sanctuary');
  await press('Escape'); await screen('settings');
  await press('Escape'); await screen('sanctuary');
  await page.evaluate(()=>{
    const key='arcane-ascension:v1';
    const save=JSON.parse(localStorage.getItem(key));
    save.meta.research={health:3,damage:3,regen:3};
    save.meta.shards=128;
    localStorage.setItem(key,JSON.stringify(save));
  });
  await page.reload();
  // 복원된 타이틀은 첫 방문과 별도 저장한다.
  await start('title-restored');
  await snap('restored');
  await press('g'); await screen('research');
  await page.locator('[data-study="mana"]').click();
  await page.locator('.study-status + button').click();
  await press('Escape'); await screen('sanctuary');
  assert.equal(await page.locator('.sanctum-wallet .num').textContent(),'113');
  await press('Tab'); await facility('마도 공방'); await ornaments();
  const choose = id => page.locator('[data-ornament="'+id+'"]').click();
  await choose('sun');
  await page.waitForTimeout(700);
  await snap('workshop');
  assert.equal(await page.locator('.forge-shards b:visible').innerText(),'113');
  await install.click();
  await choose('dawn'); await install.click();
  await choose('sun'); await install.click();
  assert.equal(await page.locator('.forge-shards b:visible').innerText(),'93');
  await choose('stars');
  await snap('stars');
  await exitOrnaments();
  await page.reload();
  await page.waitForFunction(()=>window.__ready,null,{timeout:60000});
  await screen('title'); await press('Enter'); await screen('sanctuary');
  await page.waitForTimeout(1700);
  await snap('installed');
  await press('Tab'); await facility('마도 공방'); await ornaments();
  assert.equal(await page.locator('.forge-shards b:visible').innerText(),'93');
  assert.equal(await page.locator('[aria-pressed="true"][data-ornament]').getAttribute('data-ornament'),'sun');
  await exitOrnaments();
  await press('Enter'); await screen('facilities');
  await page.locator('.sanctum-panel .menu-item').last().click(); await screen('seed');
  await page.locator('.seed-field input').fill('SANCTUARY-42'); await press('Enter');
  await screen('difficulty'); await press('Enter'); await screen('briefing');
  assert.equal(await page.locator('.brief-seed-v').innerText(),'SANCTUARY-42');
  await press('Escape'); await screen('sanctuary');
  await press('Enter'); await screen('facilities');
  await page.locator('.sanctum-panel .menu-item').nth(1).click();
  await screen('difficulty'); await press('Enter'); await screen('briefing');
  assert.equal(await page.locator('.brief-seed-v').innerText(),'SANCTUARY-42');
  await press('Escape'); await screen('sanctuary');
  for (const [key,sign,site] of [['a',-1,'대서고'],['d',1,'마도 공방']]) {
    await walk(key,'x',sign,6.5);
    await walk('w','z',-1,7.95);
    await walk(key,'x',sign,17.85);
    for(let i=0;i<7;i++) await page.mouse.wheel(0,-100);
    await page.waitForTimeout(700);
    assert.match(await page.locator('.sanctum-use').innerText(),new RegExp(site));
    const clearance=await page.evaluate(()=>{
      const {stage,engine}=window.__dev;
      const foot=stage.player.root.position.clone().project(engine.camera);
      return document.querySelector('.sanctum-use').getBoundingClientRect().top-(1-foot.y)*innerHeight*.5;
    });
    assert.ok(clearance>10,site+' 안내문이 플레이어에 너무 가깝습니다.');
    await snap(sign<0?'library':'forge');
    await press('g');
    await screen('facilities');
    await press('Escape'); await screen('sanctuary');
    await page.reload();
    await page.waitForFunction(()=>window.__ready);
    await screen('title'); await press('Enter'); await screen('sanctuary');
  }
  await walk('d','x',1,2.95);
  await walk('w','z',-1,21.4);
  assert.match(await page.locator('.sanctum-use').innerText(),/마법사의 탑/);
  await page.waitForTimeout(650);
  await snap('stairs');
  await press('g'); await screen('records');
  assert.deepEqual(errors,[]);
  }
  // 복원된 시설 앞까지 직접 걸어서 근접 동작과 줌 상태를 확인한다.
  async function walk(key,axis,sign,value) {
    await page.keyboard.down(key);
    try {
      await page.waitForFunction(([axis,sign,value])=>sign*window.__dev.stage.player.root.position[axis]>=value,
        [axis,sign,value],{timeout:15000});
    } finally { await page.keyboard.up(key); }
  }
} finally { await browser.close(); }
