import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { NETWORKS, deployContracts, indexTokenOf, parseStylusDeploy, privateKeyOf, riscZeroVerifierOf, rpcOf } from "./deploy.mjs";

const ADDRESS = "0xA6E41fFD769491a42A6e5Ce453259b93983a22EF";
const DEPLOY_TX = `0x${"11".repeat(32)}`;
const ACTIVATE_TX = `0x${"22".repeat(32)}`;
const DEPLOYED = `deployed code at address: ${ADDRESS}\ndeployment tx hash: ${DEPLOY_TX}\n`;

test("a malformed DEPLOYER_KEY is refused without quoting it", () => {
  const key = `0x${"ab".repeat(31)}c\r`;
  assert.throws(
    () => privateKeyOf("DEPLOYER_KEY", key, "nitro-devnode"),
    (error) => /64 hex digits, with or without 0x/.test(error.message) && !error.message.includes(key.slice(2, 20)),
  );
});

test("a key without 0x is returned with it", () => {
  assert.equal(privateKeyOf("TESTER_KEY", "ab".repeat(32), "arbitrum-sepolia"), `0x${"ab".repeat(32)}`);
});

test("a key with 0x is returned as it is", () => {
  assert.equal(privateKeyOf("TESTER_KEY", `0x${"ab".repeat(32)}`, "arbitrum-sepolia"), `0x${"ab".repeat(32)}`);
});

test("a first deployment's output gives the referee's deployment and activation", () => {
  const output = `${DEPLOYED}successfully activated contract ${ADDRESS} with tx ${ACTIVATE_TX}\n`;
  assert.deepEqual(parseStylusDeploy(output), { address: ADDRESS, deployTx: DEPLOY_TX, activateTx: ACTIVATE_TX });
});

test("a deployment of an already activated wasm gives no activation transaction", () => {
  const output = `${DEPLOYED}wasm already activated!\n`;
  assert.deepEqual(parseStylusDeploy(output), { address: ADDRESS, deployTx: DEPLOY_TX, activateTx: null });
});

test("a deployment that neither activated nor found the wasm activated is refused", () => {
  assert.throws(() => parseStylusDeploy(DEPLOYED), /did not activate the referee/);
});

test("the zk backend is refused without the verify program's image id", async () => {
  await assert.rejects(deployContracts({ network: "local", backend: "zk", rulesVersion: 2 }), /needs the verify program's image id/);
});

test("a chain with no pinned RISC Zero verifier is refused", () => {
  assert.throws(() => riscZeroVerifierOf(412346), /no RISC Zero verifier is pinned for chain 412346/);
});

test("the mock backend is refused on arbitrum-sepolia", async () => {
  await assert.rejects(deployContracts({ network: "arbitrum-sepolia", backend: "mock", rulesVersion: 2 }), /arbitrum-sepolia refuses the mock backend/);
});

test("ZkReferee on arbitrum-sepolia calls RISC Zero's emergency stop over its 3.1 Groth16 verifier", () => {
  assert.equal(riscZeroVerifierOf(NETWORKS["arbitrum-sepolia"].chainId), "0xA1DCB16cb765b3CA71605339F0C37Bfe0F60bA29");
});

test("ZkReferee on Arbitrum One would call RISC Zero's emergency stop over its 3.1 Groth16 verifier", () => {
  assert.equal(riscZeroVerifierOf(42161), "0x5144A37e65fd032F628663Cb21E16490378a8630");
});

const SECRET_RPC = "https://arbitrum-sepolia.example.invalid/v3/0123456789abcdef0123456789abcdef";

/** Runs `body` in a child node with rpcOf imported and ARBITRUM_SEPOLIA_RPC_URL set to `url`; returns its exit status and output. */
function childWith(env, body) {
  const dir = mkdtempSync(join(tmpdir(), "rpc-of-test-"));
  const script = join(dir, "child.mjs");
  writeFileSync(script, `import { indexTokenOf, rpcOf } from ${JSON.stringify(new URL("./deploy.mjs", import.meta.url).href)};\n${body}\n`);
  const child = spawnSync(process.execPath, [script], { env: { ...process.env, ...env }, encoding: "utf8" });
  rmSync(dir, { recursive: true, force: true });
  return { status: child.status, output: child.stdout + child.stderr };
}

const childWithRpc = (url, body) => childWith({ ARBITRUM_SEPOLIA_RPC_URL: url }, body);

test("rpcOf takes the public RPC when the operator's variable is empty", () => {
  assert.equal(rpcOf("arbitrum-sepolia", undefined, { ARBITRUM_SEPOLIA_RPC_URL: " " }), NETWORKS["arbitrum-sepolia"].rpc);
});

test("rpcOf takes the --rpc URL over the operator's variable", () => {
  assert.equal(rpcOf("arbitrum-sepolia", NETWORKS["arbitrum-sepolia"].rpc, { ARBITRUM_SEPOLIA_RPC_URL: SECRET_RPC }), NETWORKS["arbitrum-sepolia"].rpc);
});

test("rpcOf takes the operator's variable when it is set", () => {
  const { output } = childWithRpc(SECRET_RPC, "process.stdout.write(String(rpcOf('arbitrum-sepolia') === process.env.ARBITRUM_SEPOLIA_RPC_URL));");
  assert.equal(output, "true");
});

test("rpcOf refuses an operator's variable that is not a URL, without quoting it", () => {
  const { status, output } = childWithRpc("not a url 0123456789abcdef", "rpcOf('arbitrum-sepolia');");
  assert.ok(status !== 0 && output.includes("$ARBITRUM_SEPOLIA_RPC_URL is not a URL") && !output.includes("0123456789abcdef"), output);
});

test("the operator's RPC URL and its key are redacted from what a script prints, its fatal error included", () => {
  const { status, output } = childWithRpc(
    SECRET_RPC,
    "const url = rpcOf('arbitrum-sepolia'); console.log(url); console.error(new URL(url).pathname); const error = new Error('failed: ' + url); error.info = { requestUrl: url }; throw error;",
  );
  assert.ok(status === 1 && output.includes("<$ARBITRUM_SEPOLIA_RPC_URL>") && !output.includes("0123456789abcdef"), output);
});

const INDEX_TOKEN = "0123456789abcdef".repeat(4);

test("indexTokenOf refuses a missing JIRO_INDEX_TOKEN, naming the variable", () => {
  assert.throws(() => indexTokenOf({}), /export JIRO_INDEX_TOKEN/);
});

test("indexTokenOf refuses an empty JIRO_INDEX_TOKEN", () => {
  assert.throws(() => indexTokenOf({ JIRO_INDEX_TOKEN: " " }), /export JIRO_INDEX_TOKEN/);
});

test("indexTokenOf returns the operator's token", () => {
  const { output } = childWith({ JIRO_INDEX_TOKEN: INDEX_TOKEN }, "process.stdout.write(String(indexTokenOf() === process.env.JIRO_INDEX_TOKEN));");
  assert.equal(output, "true");
});

test("the index token is redacted from what a script prints, its fatal error included", () => {
  const { status, output } = childWith({ JIRO_INDEX_TOKEN: INDEX_TOKEN }, "const token = indexTokenOf(); console.log(token); throw new Error(`Bearer ${token}`);");
  assert.ok(status === 1 && output.includes("<$JIRO_INDEX_TOKEN>") && !output.includes(INDEX_TOKEN), output);
});
