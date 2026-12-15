// 정적 파일 용량 제한에 맞춰 나눈 바이트를 브라우저의 단일 MP4 요청으로 돌려준다.
import film from '../dist/prologue-info.json';

const path = '/assets/prologue/echoes';
const tag = '"' + film.hash + '"';

function rangeOf(header) {
  if (!header || header.includes(',')) return [0, film.length - 1];
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match || !(match[1] || match[2])) return null;
  const start = match[1] ? Number(match[1]) : Math.max(0, film.length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(film.length - 1, Number(match[2])) : film.length - 1;
  return start <= end ? [start, end] : null;
}

async function streamParts(request, assets, start, end, writable) {
  try {
    for (let i = Math.floor(start / film.size); i <= Math.floor(end / film.size); i++) {
      const offset = i * film.size;
      const from = Math.max(0, start - offset);
      const to = Math.min(film.size - 1, end - offset);
      const complete = from === 0 && to === Math.min(film.size, film.length - offset) - 1;
      const url = new URL(path + '-' + i + '.bin', request.url);
      const part = await assets.fetch(url, complete ? {} : { headers: { Range: 'bytes=' + from + '-' + to } });
      if (!part.ok || !part.body) throw Error('영상 조각 오류 ' + i);
      if (complete || part.status === 206) {
        await part.body.pipeTo(writable, { preventClose: true });
      } else {
        // 원본 전체를 반환하는 캐시에서도 요청 바이트만 보낸다.
        const bytes = new Uint8Array(await part.arrayBuffer());
        const writer = writable.getWriter();
        try { await writer.write(bytes.subarray(from, to + 1)); } finally { writer.releaseLock(); }
      }
    }
    await writable.close();
  } catch (error) {
    // 건너뛰기로 연결이 끊기면 남은 조각을 더 요청하지 않는다.
    await writable.abort(error).catch(() => {});
  }
}

export default {
  fetch(request, env) {
    if (new URL(request.url).pathname !== path + '.mp4') return env.ASSETS.fetch(request);
    if (!['GET', 'HEAD'].includes(request.method)) return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
    const headers = new Headers({
      'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'ETag': tag,
      'Cache-Control': 'public, max-age=86400, no-transform'
    });
    if (request.headers.get('If-None-Match') === tag) return new Response(null, { status: 304, headers });
    const validator = request.headers.get('If-Range');
    const range = validator && validator !== tag ? null : request.headers.get('Range');
    const limits = rangeOf(range);
    if (!limits) {
      headers.set('Content-Range', 'bytes */' + film.length);
      return new Response(null, { status: 416, headers });
    }
    const [start, end] = limits;
    const length = end - start + 1;
    const partial = range && !range.includes(',');
    if (partial) headers.set('Content-Range', 'bytes ' + start + '-' + end + '/' + film.length);
    headers.set('Content-Length', String(length));
    const init = { status: partial ? 206 : 200, headers };
    if (request.method === 'HEAD') return new Response(null, init);
    const { readable, writable } = new FixedLengthStream(length);
    void streamParts(request, env.ASSETS, start, end, writable);
    return new Response(readable, init);
  },
};
