# Adjust TUNE in src/data/spells/base.ts from tools/sim/out/matrix.json ratios (factor = ratio^-k, Lv2/Lv4 interpolated).
import json, re, sys, math
k = float(sys.argv[1]) if len(sys.argv) > 1 else 0.8
m = json.load(open('tools/sim/out/matrix.json', encoding='utf8'))
r = {}
for row in m['rows']: r.setdefault(row['spell'], {})[row['level']] = row['ratio']
p = 'src/data/spells/base.ts'; src = open(p, encoding='utf8').read()
def repl(mo):
    sp = mo.group(1); vals = [float(v) for v in mo.group(2).split(',')]
    if sp not in r: return mo.group(0)
    f = {L: max(0.4, min(2.5, r[sp][L] ** -k)) for L in (1, 3, 5)}
    f[2] = math.sqrt(f[1] * f[3]); f[4] = math.sqrt(f[3] * f[5])
    nv = [round(vals[i] * f[i + 1], 2) for i in range(5)]
    return f"  {sp}: [{', '.join(str(v) for v in nv)}],"
src2 = re.sub(r"  (\w+): \[([\d., ]+)\],", repl, src, count=0)
open(p, 'w', encoding='utf8').write(src2)
print(re.search(r"export const TUNE[\s\S]*?\n};", src2).group(0))
