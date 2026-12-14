// 모델과 Three.js를 한 파일에 담아 로컬 서버 없이 검토할 수 있도록 한다.
import { build } from 'esbuild';
import { readFileSync,writeFileSync } from 'node:fs';
const dir='character-review/';
const code=await build({entryPoints:['tools/blender/pilgrim_view.js'],write:false,bundle:true,minify:true,format:'iife'});
const html=`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>재의 순례자 · 스킨 미리보기</title>
<style>
*{box-sizing:border-box} body{margin:0;background:#0b0f1e;color:#f3e8cf;font:15px/1.6 "Malgun Gothic",sans-serif;display:grid;grid-template-columns:1fr 322px;height:100dvh}
main{position:relative;min-width:0;min-height:0;background:radial-gradient(ellipse at 50% 42%,#455173 0%,#19243e 50%,#090f1c 89%);overflow:hidden}
canvas{display:block;cursor:grab;touch-action:none} canvas:active{cursor:grabbing}
header,footer{position:absolute;left:0;right:0;pointer-events:none;text-align:center;color:#c2cadd;}
header{top:25px;color:#e7ce92;font:13px Georgia;letter-spacing:.38em}footer{bottom:20px;font-size:13px}
aside{border-left:1px solid #caae7536;padding:32px 27px;overflow:auto;background:linear-gradient(155deg,#191f33,#0e1121)}
h1{font:600 30px serif;margin:8px 0 4px;letter-spacing:.04em}small{color:#dbb87b;letter-spacing:.16em}p{color:#a4b2ce;font-size:13px;margin:6px 0}
section{border-top:1px solid #ece2cc22;margin-top:22px;padding-top:17px}
h2{font-size:14px;font-weight:500;color:#e1c692;margin:0 0 12px}
.row{display:flex;flex-wrap:wrap;gap:6px}button,select{background:#ffffff06;border:1px solid #adbce639;color:#c0cce0;padding:8px 9px;border-radius:5px;font:inherit;font-size:14px;cursor:pointer}
button{flex:1;white-space:nowrap}button:hover,select:hover{border-color:#bea472}button.active{background:#b69a5630;border-color:#c7a564a6;color:#ffe4a8}
select{width:100%;margin-bottom:10px}option{background:#171c30}#reset{width:100%;margin-top:22px}

@media(max-width:770px){body{grid-template-columns:1fr;grid-template-rows:57dvh 43dvh}aside{padding:14px 22px}h1{font-size:22px}header{top:10px;font-size:10px}footer{bottom:6px;font-size:11px}section{margin-top:12px;padding-top:10px}}
aside{padding:20px 23px}section{margin-top:12px;padding-top:10px}h2{margin-bottom:7px}#sets{display:grid;gap:3px}#sets button{text-align:left;padding:5px 12px}#pieces label{display:flex;align-items:center;justify-content:space-between;font-size:13px;color:#bac2db}#pieces select{width:75%;margin:2px 0;padding:5px}#reset{margin-top:13px}
#frame{display:block;width:100%;accent-color:#e7ce92;margin:7px 0 9px}#sets,#suits{display:grid;grid-template-columns:1fr 1fr;gap:4px}#sets button,#suits button{padding:7px 2px;font-size:12px;text-align:center}
</style>
<main><header>ARCANE ASCENSION</header><footer>드래그로 회전 · 휠로 확대 · 우클릭 드래그로 이동</footer></main>
<aside><small>마도 공방　/　스킨 미리보기</small><h1>청람의 순례자</h1><p id="price"></p>
<section><h2>시점</h2><div class="row" id="views"></div></section>
<section><h2>세트 · 기억의 파편</h2><div id="sets"></div></section><section><h2>인형옷 · 지팡이 유지</h2><div id="suits"></div></section><section><h2>부위별 조합</h2><div id="pieces"></div></section>
<section><h2>동작</h2><select id="motion" aria-label="동작"></select><input id="frame" aria-label="동작 재생 위치" type="range" min="0" max="1" step="0.001" value="0"><div class="row"><button id="pause">일시 정지</button><button id="rotate">자동 회전</button></div></section>

<button id="reset">처음 모습으로</button><p>이 화면의 변경은 게임에 저장되지 않습니다.</p></aside>
<script id="model" type="application/octet-stream">${readFileSync(dir+'Pilgrim.glb').toString('base64')}</script>
<script>${code.outputFiles[0].text.replaceAll('</script','<\\/script')}</script></html>`;
writeFileSync(dir+'Pilgrim.html',html);
