"""두 원본 ZIP에서 전투용 모노 FLAC과 구간표를 만든다. Python + NumPy + FFmpeg."""
import subprocess
from pathlib import Path
from zipfile import ZipFile

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'captures/audio/magic-sources'
OUT = ROOT / 'src/audio/sfx'
SR = 32000

# 별칭, 원본 WAV 이름, 사용할 시작·끝(ms). 긴 차징은 발사 직전부터 사용한다.
SAMPLER = [
    ('flare', 'fire_cast_02', 385, 1100),
    ('blast', 'fire_blast_02', 0, 800),
    ('flame', 'fire_flame_burst_02', 0, 720),
    ('frost', 'ice_cast_03', 405, 945),
    ('crack', 'ice_impact_01', 0, 360),
    ('shards', 'ice_impact_04', 0, 1150),
    ('charge', 'lightning_cast_02', 327, 880),
    ('zap', 'lightning_zap_04', 0, 590),
    ('buffet', 'wind_impact_02', 0, 700),
    ('stone', 'earth_cast_02', 364, 728),
    ('wave', 'water_cast_04', 462, 1170),
    ('wash', 'water_impact_03', 0, 720),
    ('splash', 'water_splash_03', 0, 660),
    ('acid', 'poison_cast_01', 657, 1300),
    ('venom', 'poison_cast_04', 361, 964),
    ('drain', 'shadow_drain_loop_03', 1840, 2680),
    ('halo', 'holy_cast_02', 446, 1140),
    ('radiance', 'holy_cast_01', 566, 1180),
    ('pulse', 'arcane_impact_04', 0, 785),
    ('warp', 'arcane_teleport_04', 792, 1470),
]
PLINKFX = [
    ('ignite', 'ignite-1', 0, 510),
    ('bolt', 'lightning-1', 0, 1330),
    ('glass', 'glass-break-1', 0, 550),
    ('rubble', 'debris-1', 0, 570),
    ('gust', 'wind-1', 355, 1270),
    ('cut', 'whoosh-1', 0, 421),
    ('collapse', 'implosion-1', 190, 900),
    ('curse', 'curse-1', 44, 1010),
    ('dispel', 'dispel-1', 0, 600),
    ('bubble', 'bubble-1', 0, 286),
]


def cut(wav, start, end):
    # 원본은 모두 48 kHz. 고역을 정리한 후 32 kHz로 내려서 저속 재생 시에도 질감을 유지한다.
    raw = subprocess.run([
        'ffmpeg', '-v', 'error', '-i', 'pipe:0', '-ac', '1', '-ar', str(SR),
        '-af', 'highpass=f=42,lowpass=f=12500', '-f', 'f32le', 'pipe:1',
    ], input=wav, stdout=subprocess.PIPE, check=True).stdout
    x = np.frombuffer(raw, '<f4')[start * SR // 1000:end * SR // 1000].copy()
    if len(x) != (end - start) * SR // 1000 or not np.isfinite(x).all() or max(abs(x)) < 0.001:
        raise ValueError('음원 길이 또는 신호 오류')
    attack = SR * (14 if start else 1) // 1000
    release = min(len(x) // 3, SR * 140 // 1000)
    x[:attack] *= np.linspace(0, 1, attack)
    x[-release:] *= np.linspace(1, 0, release) ** 2
    x *= 0.92 / np.max(np.abs(x))
    return np.rint(x * 32767).astype('<i2').tobytes()


def main():
    index = {}
    pcm = bytearray()
    for archive, clips in [('Magic_Spells_FREE_Sampler.zip', SAMPLER), ('plinkfx-v0.3.0.zip', PLINKFX)]:
        with ZipFile(SOURCE / archive) as z:
            for key, name, start, end in clips:
                path, = [p for p in z.namelist() if p.endswith('/' + name + '.wav')]
                index[key] = [len(pcm) // (2 * SR // 1000), end - start]
                pcm.extend(cut(z.read(path), start, end))
                pcm.extend(bytes(SR // 100 * 2))  # 인접 구간 사이에 10 ms 여백
    subprocess.run([
        'ffmpeg', '-v', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0',
        '-compression_level', '8', '-bitexact', '-y', str(OUT / 'magic.flac'),
    ], input=pcm, check=True)
    rows = [f'  "{key}": {span}' for key, span in index.items()]
    (OUT / 'magicClips.json').write_text('{\n' + ',\n'.join(rows) + '\n}\n', encoding='utf-8', newline='\n')
    print(len(index), 'clips,', len(pcm) / (2 * SR), 's,', (OUT / 'magic.flac').stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
