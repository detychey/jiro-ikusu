"""Attribute per-pc RV32IM instruction counts to source lines and inline chains.
usage: JIRO_CORE=<the measured core/src/ directory, with its trailing slash> rv32-attribute.py <elf> <histdir> <out.json> <vector names...>"""
import json, subprocess, sys, os, collections
elf, histdir, out = sys.argv[1], sys.argv[2], sys.argv[3]
names = sys.argv[4:]
hist = collections.Counter()
for n in names:
    for line in open("%s/%s.hist" % (histdir, n.replace("/", "__"))):
        pc, c = line.split("\t")
        hist[int(pc, 16)] += int(c)
pcs = sorted(hist)
res = subprocess.run(["llvm-symbolizer", "--obj=" + elf, "--inlines", "--demangle", "--output-style=JSON"],
                     input="\n".join(hex(p) for p in pcs), capture_output=True, text=True).stdout
JIRO = os.environ["JIRO_CORE"]  # the directory of the measured core/src/, with its trailing slash
def short(path):
    if path.startswith(JIRO):
        return "jiro:" + path[len(JIRO):]
    i = path.find("/library/")
    if i >= 0:
        return "std:" + path[i + 9:]
    i = path.find("tiny-keccak")
    if i >= 0:
        return "tiny-keccak:" + os.path.basename(path)
    return os.path.basename(path)
total = sum(hist.values())
by_line = collections.Counter(); by_fn = collections.Counter(); by_chain = collections.Counter(); by_corefn = collections.Counter(); by_coreline = collections.Counter()
for line in res.splitlines():
    j = json.loads(line)
    pc = int(j["Address"], 16); c = hist[pc]
    frames = [(s["FunctionName"], short(s["FileName"]), s["Line"]) for s in j["Symbol"]]
    if not frames:
        by_fn["?"] += c; continue
    inner = frames[0]
    by_line["%s:%s" % (inner[1], inner[2])] += c
    by_fn[inner[0]] += c
    # innermost frame that lies in jiro-core's own sources
    core = next((f for f in frames if f[1].startswith("jiro:")), None)
    if core:
        by_corefn[core[0]] += c
        by_coreline["%s:%s" % (core[1], core[2])] += c
    else:
        by_corefn["(outside core: %s)" % frames[-1][0]] += c
    by_chain[" < ".join(f[0].split("::")[-1] if len(f[0]) > 40 else f[0] for f in frames[:5])] += c
def top(counter, n):
    return [(k, v, round(100 * v / total, 2)) for k, v in counter.most_common(n)]
json.dump({"total": total, "by_core_function": top(by_corefn, 60), "by_core_line": top(by_coreline, 80), "by_inner_function": top(by_fn, 40), "by_chain": top(by_chain, 60)}, open(out, "w"), indent=1)
print("total", format(total, ","))
print("\n== by innermost jiro-core function ==")
for k, v, p in top(by_corefn, 28): print("%6.2f%% %13s  %s" % (p, format(v, ","), k))
print("\n== by jiro-core source line ==")
for k, v, p in top(by_coreline, 40): print("%6.2f%% %13s  %s" % (p, format(v, ","), k))
