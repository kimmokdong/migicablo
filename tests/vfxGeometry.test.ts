import test from 'node:test';
import assert from 'node:assert/strict';
import { Geo } from '../src/vfx/core/geometry';
import { polar, sculpt, strands } from '../src/vfx/core/sculpt';

test('주문 외피는 재사용되며 위치, 법선, UV가 같은 수의 유효한 정점을 갖는다', () => {
  const shapes = [() => Geo.comet(), () => Geo.blast(), () => Geo.wave(), () => Geo.shard(0.27, 6, 0.3),
    ...[0, 1, 2, 3].map(i => () => Geo.crag(i))];
  for (const make of shapes) {
    const g = make();
    assert.equal(make(), g);
    const count = g.getAttribute('position').count;
    assert.ok(count > 0);
    for (const name of ['position', 'normal', 'uv']) {
      const attr = g.getAttribute(name);
      assert.equal(attr.count, count);
      assert.ok(attr.array.every(Number.isFinite));
    }
    assert.ok(!g.index || g.index.array.every(i => i < count));
    assert.ok(g.boundingSphere && Number.isFinite(g.boundingSphere.radius));
  }
});

test('화염구 꼬리는 진행 방향 뒤로 뻗고 서리 창의 기준 길이는 1이다', () => {
  const comet = Geo.comet(), ice = Geo.shard(0.27, 6, 0.3);
  comet.computeBoundingBox();
  ice.computeBoundingBox();
  assert.ok(comet.boundingBox!.min.z < -2 && comet.boundingBox!.max.z <= 1.001);
  assert.ok(Math.abs(ice.boundingBox!.min.z + 0.3) < 1e-6);
  assert.ok(Math.abs(ice.boundingBox!.max.z - 0.7) < 1e-6);
});

test('파도는 좌우 폭과 지면 접점을 유지하고 마루 아래가 오목하게 말린다', () => {
  const width = 48, rows = 36, pos = Geo.wave(width, rows).getAttribute('position');
  const centre = (row: number) => row * (width + 1) + width / 2;
  assert.equal(pos.getX(0), -0.5);
  assert.equal(pos.getX(width), 0.5);
  assert.equal(pos.getY(centre(0)), 0);
  assert.ok(Math.abs(pos.getY(centre(rows))) < 0.001);
  assert.ok(pos.getZ(centre(24)) > pos.getZ(centre(30)));
  assert.ok(pos.getY(centre(18)) > pos.getY(centre(18) - width / 2));
});

test('같은 주문의 변형은 공유하되 다른 주문과 원본 메시를 바꾸지 않는다', () => {
  const sphere = Geo.sphere(18, 12);
  const positions = sphere.getAttribute('position').array.slice();
  const ice = sculpt(sphere, 'frost'), magma = sculpt(sphere, 'molten');
  assert.equal(sculpt(sphere, 'frost'), ice);
  assert.notEqual(magma, ice);
  assert.deepEqual(sphere.getAttribute('position').array, positions);
  assert.notDeepEqual(ice.getAttribute('position').array, magma.getAttribute('position').array);
  for (const g of [ice, magma, sculpt(sphere, 'finger'), sculpt(Geo.cone(), 'hat')]) {
    assert.ok(g.boundingSphere && Number.isFinite(g.boundingSphere.radius));
    for (const name of ['position', 'normal', 'uv']) assert.ok(g.getAttribute(name).array.every(Number.isFinite));
  }
});

test('한 메시로 그리는 여러 궤적은 삼각형과 셰이더의 UV 구간을 분리한다', () => {
  const count = 6, steps = 24, row = (steps+1)*2;
  const flow = strands(count, steps, -1, [0,0,1], [1,1,1], (i,u,w,p) => {
    polar(p, i+u, 1+w*0.04, u);
  });
  const g = flow.geometry(), indices = g.index!, uv = g.getAttribute('uv');
  assert.equal(flow.geometry(), g);
  assert.equal(uv.count, count*row);
  assert.equal(indices.count, count*steps*6);
  assert.ok(g.boundingSphere && Number.isFinite(g.boundingSphere.radius));
  for (let j = 0; j < indices.count; j++) {
    const strip = Math.floor(j/(6*steps)), vertex = indices.getX(j);
    assert.equal(Math.floor(vertex/row), strip);
    assert.equal(Math.floor(uv.getX(vertex)), strip);
    assert.equal(uv.getY(vertex), vertex%2);
  }
});
