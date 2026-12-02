"""Compares a variant's instruction counts with the baseline's. usage: rv32-compare.py <base.tsv> <variant.tsv>"""
import sys


def load(path):
    rows = [line.rstrip("\n").split("\t") for line in open(path)][1:]
    return {row[0]: row for row in rows}


base, variant = load(sys.argv[1]), load(sys.argv[2])
different = [name for name in base if base[name][1:6] != variant[name][1:6]]
print("result fields equal to the baseline on %d of %d vectors%s" % (len(base) - len(different), len(base), "" if not different else "; DIFFERENT: " + ", ".join(different)))
for title, prefix in (("gate set (vectors/levels)", "levels/"), ("game vectors (vectors/game)", "game/")):
    b = sum(int(row[6]) for name, row in base.items() if name.startswith(prefix))
    v = sum(int(row[6]) for name, row in variant.items() if name.startswith(prefix))
    print("%-30s base %13s  variant %13s  %+.2f%%" % (title, format(b, ","), format(v, ","), 100.0 * (v - b) / b))
for name in ("levels/13-worst", "levels/10-worst", "game/worst-case", "game/work-budget", "game/open-field-empty"):
    if name in base:
        b, v = int(base[name][6]), int(variant[name][6])
        print("  %-24s %12s -> %12s  %+.2f%%" % (name, format(b, ","), format(v, ","), 100.0 * (v - b) / b))
if different:
    sys.exit(1)
