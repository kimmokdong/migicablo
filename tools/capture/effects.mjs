// 실제 마법 전시장 시전을 고정 시간 단위로 촬영한다. node tools/capture/effects.mjs before <url> [id,...|all]
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
const [, , tag = 'after', url = 'http://127.0.0.1:5173/', requested = 'sample', profile = 'low'] = process.argv;
const out = 'output/playwright';
mkdirSync(out, {recursive:true});
const browser = await chromium.launch({channel:'chrome',args:['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist','--mute-audio']});
try {
  const errors = [];
  const page = await browser.newPage({viewport:requested==='all' ? {width:640,height:360} : {width:1280,height:720}});
  page.on('pageerror',err=>errors.push(err.message));
  page.on('console',msg=>{if(msg.type()==='error'||/WebGL: INVALID|Shader Error/.test(msg.text())) errors.push(msg.text().slice(0,800));});
  async function open() {
    await page.goto(new URL('?scene=gallery&mute=1&seed=VFX',url).href,{timeout:90000});
    await page.waitForFunction(()=>window.__ready && window.__gallery && window.__dev?.sim?.time > 0.25,null,{timeout:90000});
    return page.evaluate(install);
  }
  async function install(){
    const queue = [];
    const request = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = cb=>queue.push(cb);
    // 이미 예약된 브라우저 프레임이 게임 루프를 큐로 넘기기 전에 시전을 시작하면 첫 주문이 누락된다.
    await new Promise(resolve=>request(resolve));
    if (!queue.length) throw Error('전시장 프레임 대기열이 비어 있습니다.');
    let clock = performance.now();
    const {rig,sim,stage,engine} = window.__dev;
    const update = rig.update.bind(rig);
    let center = 0;
    rig.update = (...args)=>{
      rig.showcase.z -= center;
      update(...args);
      rig.showcase.z += center;
    };
    window.captureVfx = (id,review,profile)=>{
      const self = ['galeBlades','umbralField','miasma','infernoTornado'].includes(id);
      center = self ? 1 : 4;
      rig.distance = self ? 14 : 16;
      rig.yaw = 1.08;
      rig.snap(sim.player.x,sim.player.y,sim.player.z-center);
      history.replaceState(null,'','#spell='+id);
      dispatchEvent(new HashChangeEvent('hashchange'));
      const frames = {};
      const targets = [7,10,12,17,24,32,43];
      const steps = profile==='low' ? 1 : 3;
      let peak = 0;
      const film = profile === 'film';
      for (let i=0;i<=(film ? 47 : 43);i++) {
        for(let j=0;j<steps;j++) {
          clock+=50/steps;
          for(const cb of queue.splice(0))cb(clock);
          const tick = i*steps+j;
          if (film && tick >= 24 && tick%2===1) frames[tick]=engine.canvas.toDataURL('image/jpeg',.95).split(',')[1];
        }
        if(i===1)stage.vfx.reset(0);
        const s=stage.vfx.stats();
        peak=Math.max(peak,s.particles+s.particlesAlpha);
        if(!film && review && targets.includes(i))frames[i]=engine.canvas.toDataURL('image/jpeg',.95).split(',')[1];
        if(!review && i>=31 && window.__gallery.report().casts)break;
      }
      const {casts,id:selected,hits}=window.__gallery.report();
      return {casts,selected,hits,peak,frames};
    };
    return window.__gallery.spellIds;
  }
  const ids = await open();
  const sample = [...new Set([...ids.slice(0,10),'infernoTornado','hellfire','glacierLances','thermalShock','stormDeluge','emSingularity'])].filter(v=>ids.includes(v));
  const list=requested==='all'?ids:requested==='sample'?sample:requested.split(',');
  console.log('전시장',ids.length,'검사',list.join(','));
  const misses=[];
  for (const id of list) {
    if(!ids.includes(id))throw Error('등록되지 않은 주문 '+id);
    if (profile==='film' && id!==list[0]) await open();
    const {frames,casts,selected,hits,peak}=await page.evaluate(args=>window.captureVfx(...args),[id,requested!=='all',profile]);
    if(!casts||selected!==id)misses.push(id);
    const prefix = out+'/vfx-'+tag+'-'+id;
    if (profile==='film') {
      const enc = spawnSync('ffmpeg',['-loglevel','error','-y','-framerate','30','-f','image2pipe','-vcodec','mjpeg','-i','-',
        '-an','-c:v','libx264','-preset','veryfast','-crf','15','-pix_fmt','yuv420p','-movflags','+faststart',prefix+'.mp4'],
        {input:Buffer.concat(Object.values(frames).map(v=>Buffer.from(v,'base64'))),windowsHide:true});
      if (enc.status !== 0) throw enc.error ?? Error(enc.stderr.toString());
    } else {
      for(const [i,data] of Object.entries(frames))writeFileSync(prefix+'-'+i+'.jpg',Buffer.from(data,'base64'));
    }
    if(requested!=='all')console.log(id,{casts,hits,peak});
    if(errors.length)throw Error(errors.slice(0,2).join('\n'));
  }
  console.log('검사 완료',list.length,'시전 누락',misses,'오류',errors.length);
  if(errors.length||misses.length)process.exitCode=1;
}finally{
  await browser.close();
}
