import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bufferGoal, bufferedAhead, FilmBuffer } from '../src/ui/prologueMedia';

function movie(end: number, idle = false) {
  const buffered = { length: 1, start: () => 0, end: () => end };
  return { buffered, readyState: 3, networkState: idle ? 1 : 2, NETWORK_IDLE: 1 } as HTMLVideoElement;
}

test('장면을 넘긴 뒤 끊어진 뒷구간을 앞부분의 준비 시간에 합산하지 않는다', () => {
  const ranges = { length: 2, start: (i: number) => [0, 70][i], end: (i: number) => [12, 85][i] };
  assert.equal(bufferedAhead(ranges, 5), 7);
  assert.equal(bufferedAhead(ranges, 45), 0);
  assert.equal(bufferedAhead(ranges, 74), 11);
});

test('빠른 회선은 초반만 준비하고 느린 회선은 부족한 분량을 더 기다린다', () => {
  assert.equal(bufferGoal(115, 2), 16);
  assert.equal(bufferGoal(7, .1), 7);
  assert.equal(new FilmBuffer().check(movie(17), 0, 0).ready, true);
  const slow = new FilmBuffer();
  slow.check(movie(15), 0, 0);
  const state = slow.check(movie(16), 0, 2);
  assert.equal(state.ready, false);
  assert.ok(state.goal > 45);
  assert.equal(slow.check(movie(115), 0, 2).ready, true);
});

test('브라우저의 선로딩 중단과 실제 네트워크 정지를 구분한다', () => {
  const capped = new FilmBuffer();
  capped.check(movie(8, true), 0, 0);
  assert.ok(capped.check(movie(8, true), 0, 1.5).ready);
  const empty = new FilmBuffer();
  assert.equal(empty.check(movie(0, true), 0, 2).ready, false);
  assert.equal(empty.check(movie(0), 0, 10).failed, true);
  const late = new FilmBuffer();
  assert.equal(late.check(movie(5), 0, 1).ready, false);
  assert.equal(late.check(movie(6), 0, 11).failed, false);
});
