import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import crypto from "node:crypto";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../src/app/kiosk.tsx", import.meta.url), "utf8");

test("recognition assets match the pinned manifest", () => {
  const manifestSource = fs.readFileSync(new URL("../src/services/kioskAssets.ts", import.meta.url), "utf8");
  const manifest = JSON.parse(manifestSource.slice(manifestSource.indexOf("{"), manifestSource.lastIndexOf("}") + 1));
  for (const [name, expected] of Object.entries(manifest)) {
    const bytes = fs.readFileSync(new URL("../../node_backend/public/kiosk-assets/1.7.15/" + name, import.meta.url));
    assert.equal(crypto.createHash("sha256").update(bytes).digest("hex"), expected);
  }
});

test("the embedded scanner is valid JavaScript", () => {
  const start = source.indexOf("const kioskCameraHtml");
  const end = source.indexOf("type ScreenMode", start);
  const code = ts.transpile(source.slice(start, end), { target: ts.ScriptTarget.ES2022 });
  const render = Function("KIOSK_ASSET_HASHES", "MODEL_VERSION", code + "; return kioskCameraHtml;")({}, "test");
  const html = render("https://example.com/kiosk-assets/1.7.15/");
  const script = html.split("<script>")[1].split("</script>")[0];
  assert.doesNotThrow(() => new vm.Script(script));
});

function handler(name, nextName, dependencies) {
  const start = source.indexOf("  const " + name + " =");
  const end = source.indexOf("  const " + nextName + " =", start + 1);
  assert.ok(start >= 0 && end > start);
  const code = ts.transpile(source.slice(start, end), { target: ts.ScriptTarget.ES2022 });
  return Function(...Object.keys(dependencies), code + "\nreturn " + name)(...Object.values(dependencies));
}

test("uncertain punch keeps the same persisted request and retries once", async () => {
  let saved = null;
  const payloads = [];
  let mode;
  let fail = true;
  const submissionRef = { current: false };
  const submit = handler("autoConfirmProposal", "handleAdminExit", {
    kioskToken: "device", submissionRef, mountedRef: { current: true }, successTimerRef: { current: null },
    KIOSK_PENDING_KEY: "pending",
    SecureStore: {
      setItemAsync: async (_, value) => saved = value,
      deleteItemAsync: async () => saved = null,
    },
    api: { post: async (_, payload) => {
      payloads.push(payload);
      if (fail) throw new Error("response lost");
      return { data: { id: 77, action: "punch_in", server_time: "2026-12-03T00:00:00Z" } };
    } },
    setMode: value => mode = value, setConfirmation: () => {}, setSuccessData: () => {},
    setConfirmBusy: () => {}, setErrorMsg: () => {}, setTimeout: () => 1,
  });
  const proposal = { transaction_id: "original", employee: { name: "Test" } };
  await submit(proposal);
  assert.equal(mode, "confirm");
  assert.deepEqual(JSON.parse(saved), proposal);
  fail = false;
  await Promise.all([submit(JSON.parse(saved)), submit(proposal)]);
  assert.equal(payloads.length, 2);
  assert.deepEqual(payloads[0], payloads[1]);
  assert.equal(saved, null);
  assert.equal(mode, "success");
});

test("cancelled recognition response cannot submit attendance", async () => {
  let resolve;
  let confirmed = false;
  const sessionRef = { current: 1 };
  const scan = handler("handleWebViewMessage", "handlePinVerify", {
    sessionRef, recognizing: false, kioskToken: "device", mountedRef: { current: true },
    recognitionRef: { current: new AbortController() },
    setCameraStatus: () => {}, setRecognizing: () => {}, cancelScan: () => {},
    setErrorMsg: () => {}, autoConfirmProposal: async () => confirmed = true,
    api: { post: () => new Promise(done => resolve = done) },
  });
  const pending = scan({ nativeEvent: { data: JSON.stringify({ type: "DESCRIPTOR", descriptor: [] }) } }, 1);
  sessionRef.current++;
  resolve({ data: { transaction_id: "cancelled" } });
  await pending;
  assert.equal(confirmed, false);
});
