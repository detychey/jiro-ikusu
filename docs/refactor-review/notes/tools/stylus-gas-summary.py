"""Tabulates the gate set's gas for each variant measured by stylus-gas-variants.sh.
usage: stylus-gas-summary.py <WORK directory> [<baseline name, default base>]"""
import glob, os, re, statistics, sys

work = sys.argv[1]
baseline = sys.argv[2] if len(sys.argv) > 2 else "base"
tables = {}
for path in sorted(glob.glob(os.path.join(work, "gas-*.txt"))):
    table = {}
    for line in open(path):
        cells = [cell.strip() for cell in line.strip().strip("|").split("|")]
        if len(cells) >= 4 and "/" in cells[0] and re.fullmatch(r"[\d,]+", cells[-1]):
            table[cells[0]] = int(cells[-1].replace(",", ""))
    if "0 mismatches" not in open(path).read():
        sys.exit("%s: stylus-gas.mjs did not report 0 mismatches" % path)
    tables[os.path.basename(path)[4:-4]] = table


def gate(table):
    return [gas for name, gas in table.items() if name.startswith("levels/")]


base = sum(gate(tables[baseline]))
print("| Build | Gate set: minimum | Median | Maximum | Sum of the 32 | Against %s | At or under 1,000,000 |" % baseline)
print("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
for name in [baseline] + sorted(set(tables) - {baseline}):
    gas = gate(tables[name])
    print("| %s | %s | %s | %s | %s | %+.1f%% | %d |" % (name, format(min(gas), ","), format(int(statistics.median(gas)), ","), format(max(gas), ","), format(sum(gas), ","), 100.0 * (sum(gas) - base) / base, sum(1 for value in gas if value <= 1_000_000)))
