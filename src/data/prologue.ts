// 영상과 악보의 시계는 장면 단위, 자막은 장면 시작을 기준으로 한 초 단위다.
export interface Caption {
  start: number;
  end: number;
  lines: [string, string?];
  delay?: number;
}

export interface Shot {
  scene: 'opening' | 'islands' | 'promise' | 'ruins' | 'memory' | 'rift' | 'ember' | 'aftermath' | 'absence' | 'gate' | 'seal' | 'rekindle' | 'together';
  seconds: number;
  captions: Caption[];
  poster: number;
}

export const PROLOGUE: Shot[] = [
  { scene: 'opening', seconds: 3, poster: 1.6, captions: [] },
  { scene: 'islands', seconds: 8, poster: 2.4, captions: [
    { start: 1, end: 6.3, lines: ['기억나? 저녁마다 우리 둘이 등불을 켜면', '섬과 섬 사이로 길이 환하게 이어졌잖아.'] },
  ] },
  { scene: 'promise', seconds: 6, poster: 3.8, captions: [
    { start: .65, end: 5.65, lines: ['등불이 꺼진 섬엔 내 빛이 닿지 않았어.', '넌 혼자 불을 살리러 갔지. 금방 오겠다며.'] },
  ] },
  { scene: 'ruins', seconds: 8, poster: 3.9, captions: [
    { start: 1, end: 3.6, lines: ['그날 밤, 하늘이 갈라졌어.'] },
    { start: 4, end: 6.5, lines: ['네가 돌아올 다리도 무너졌지.'] },
  ] },
  { scene: 'memory', seconds: 8, poster: 3.55, captions: [
    { start: 1, end: 3.8, lines: ['오늘도 조용하네. …괜찮아, 또 보낼게.'] },
    { start: 4.3, end: 6.8, lines: ['길을 잃었으면… 이 빛을 따라와.'] },
  ] },
  { scene: 'rift', seconds: 4, poster: 3.3, captions: [] },
  { scene: 'ember', seconds: 8, poster: 5.8, captions: [
    { start: 1.5, end: 3.8, lines: ['…진짜 너야?'] },
    { start: 4.3, end: 7.6, lines: ['금방 온다며… 늦었잖아.', '…어서 와.'], delay: .8 },
  ] },
  { scene: 'aftermath', seconds: 10, poster: 5.6, captions: [
    { start: .85, end: 3.5, lines: ['…많이 달라졌지?'] },
    { start: 4, end: 9.55, lines: ['네가 떠난 그날 밤, 등불이 하나씩 꺼졌어.', '섬들은 균열 너머로 흩어졌고…'] },
  ] },
  { scene: 'absence', seconds: 10, poster: 7.5, captions: [
    { start: .85, end: 4.1, lines: ['다른 애들이 어디 있는지는… 나도 몰라.'] },
    { start: 4.95, end: 9.3, lines: ['그날 이후로 이곳에 돌아온 원소술사는', '네가 처음이야.'], delay: 1.25 },
  ] },
  { scene: 'gate', seconds: 10, poster: 4.3, captions: [
    { start: .95, end: 4.95, lines: ['…어?', '저 문이 네 원소에 반응하고 있어!'], delay: 1.05 },
    { start: 6, end: 9.6, lines: ['잠깐만. 이 소리…', '등불이잖아?'], delay: 1.1 },
  ] },
  { scene: 'seal', seconds: 14, poster: 8, captions: [
    { start: .8, end: 5.5, lines: ['다들 등불이 완전히 꺼지기 전에', '마지막 불씨를 봉인해 뒀어.'] },
    { start: 5.95, end: 8.95, lines: ['그 불씨가… 아직 살아 있었구나.'] },
    { start: 9.35, end: 13.7, lines: ['네 원소라면 저 봉인을 풀 수 있어.', '다시 등불을 켤 수 있다고!'] },
  ] },
  { scene: 'rekindle', seconds: 13, poster: 10.6, captions: [
    { start: .6, end: 3.65, lines: ['우리가 다시 등불을 밝혀 나가면…'] },
    { start: 4, end: 7.75, lines: ['흩어진 섬들 사이에도 다시 길이 생길 거야.'] },
    { start: 8.05, end: 12.8, lines: ['그러면 다른 애들도…', '너처럼 그 빛을 따라 집에 돌아올 수 있을지 몰라.'], delay: .6 },
  ] },
  { scene: 'together', seconds: 13, poster: 8.6, captions: [
    { start: .45, end: 4.5, lines: ['…그래도 지금은 조금 쉬자.', '이제 겨우 돌아왔잖아.'] },
    { start: 4.95, end: 7.3, lines: ['…응?'] },
    { start: 7.7, end: 10.45, lines: ['그래. 이번엔 나도 같이 갈게.'] },
  ] },
];

export function captionAt(shot: Shot, elapsed: number) {
  return shot.captions.find(c => elapsed >= c.start && elapsed < c.end);
}

// 수동 장면 이동과 자동 재생이 같은 컷 경계를 사용한다.
export const SHOT_STARTS = PROLOGUE.map((_, i) =>
  PROLOGUE.slice(0, i).reduce((time, shot) => time + shot.seconds, 0));
export const STORY_DURATION = PROLOGUE.reduce((time, shot) => time + shot.seconds, 0);
export function shotAt(time: number): number {
  const next = SHOT_STARTS.findIndex(start => start > time);
  return next < 0 ? PROLOGUE.length - 1 : Math.max(0, next - 1);
}
