"""Prints one line per game and gate-set vector for the scratch RV32IM tools: name, level hex,
journal hex, weightBp, the expected result (ok:ticks:claimBp:levelScore:endReason or err:code) and
the vector's traceKeccak. usage: vectors-tsv.py <vectors directory>"""
import glob, json, os, sys

for kind in ("game", "levels"):
    for path in sorted(glob.glob(os.path.join(sys.argv[1], kind, "*.json"))):
        vector = json.load(open(path))
        outcome = vector.get("outcome")
        if isinstance(outcome, dict):
            expected = "ok:%d:%d:%d:%d" % (outcome["ticksUsed"], outcome["claimBp"], outcome["levelScore"], outcome["endReason"])
        else:
            expected = "err:%s" % vector["error"]
        name = "%s/%s" % (kind, os.path.basename(path)[:-5])
        print("\t".join([name, vector["level"][2:], vector["journal"][2:], str(vector["weightBp"]), expected, vector["traceKeccak"][2:]]))
