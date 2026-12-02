import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

// Shared mock state exposed via globalThis for virtual ESM hooks
const store = new Map();
let failRefreshWrite = false;

globalThis.__hrmsTestMocks = {
  store,
  SecureStore: {
    async getItemAsync(k) {
      return store.has(k) ? store.get(k) : null;
    },
    async setItemAsync(k, v) {
      if (failRefreshWrite && k === "refresh_token") {
        throw new Error("Keychain write failed");
      }
      store.set(k, v);
    },
    async deleteItemAsync(k) {
      store.delete(k);
    },
  },
  Platform: { OS: "android" },
  Constants: { expoConfig: { hostUri: "127.0.0.1:8081" } },
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "react-native" ||
      specifier === "expo-secure-store" ||
      specifier === "expo-constants"
    ) {
      return { url: `test-mock:${specifier}`, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === "test-mock:react-native") {
      return {
        format: "module",
        source: "export const Platform = globalThis.__hrmsTestMocks.Platform;",
        shortCircuit: true,
      };
    }
    if (url === "test-mock:expo-secure-store") {
      return {
        format: "module",
        source:
          "const s = globalThis.__hrmsTestMocks.SecureStore; export const getItemAsync = s.getItemAsync; export const setItemAsync = s.setItemAsync; export const deleteItemAsync = s.deleteItemAsync;",
        shortCircuit: true,
      };
    }
    if (url === "test-mock:expo-constants") {
      return {
        format: "module",
        source: "export default globalThis.__hrmsTestMocks.Constants;",
        shortCircuit: true,
      };
    }
    return nextLoad(url, context);
  },
});

const axiosMod = await import("axios");
const axios = axiosMod.default;
const apiMod = await import("../src/services/api.ts");
const { default: api, refreshAccessToken, isAuthFailureError, registerLogoutCallback, registerTokenChangeCallback, setAuthToken } = apiMod;

describe("BUG-002: Shared Single-Flight Refresh Token Rotation", () => {
  beforeEach(() => {
    store.clear();
    failRefreshWrite = false;
    setAuthToken(null);
    registerLogoutCallback(() => {});
    registerTokenChangeCallback(() => {});
  });

  it("shares a bounded refresh and allows a new attempt after a timeout", async () => {
    store.set("refresh_token", "refresh-v1");
    const timeout = Object.assign(new Error("Refresh timed out"), { code: "ECONNABORTED" });
    const originalPost = axios.post;
    let requests = 0;
    axios.post = async (_url, _body, config) => {
      assert.equal(config.timeout, 15000);
      requests += 1;
      if (requests === 1) throw timeout;
      return { data: { access: "access-v2", refresh: "refresh-v2" } };
    };

    try {
      const results = await Promise.allSettled([refreshAccessToken(), refreshAccessToken()]);
      assert.deepEqual(results, [
        { status: "rejected", reason: timeout },
        { status: "rejected", reason: timeout },
      ]);
      assert.equal(requests, 1);
      assert.equal(isAuthFailureError(timeout), false);
      assert.equal(await refreshAccessToken(), "access-v2");
      assert.equal(requests, 2);
    } finally {
      axios.post = originalPost;
    }
  });

  it("persists both rotated access and refresh tokens and never reuses the old refresh token", async () => {
    store.set("token", "expired-access");
    store.set("refresh_token", "refresh-v1");

    const seenRefreshTokens = [];
    const origPost = axios.post;
    axios.post = async (_url, body) => {
      seenRefreshTokens.push(body.refresh_token);
      if (body.refresh_token === "refresh-v1") {
        return { data: { access: "access-v2", refresh: "refresh-v2" } };
      }
      if (body.refresh_token === "refresh-v2") {
        return { data: { access: "access-v3", refresh: "refresh-v3" } };
      }
      throw Object.assign(new Error("Replay detected"), { response: { status: 401 } });
    };

    try {
      let callbackToken = null;
      registerTokenChangeCallback((t) => {
        callbackToken = t;
      });

      const a2 = await refreshAccessToken();
      assert.equal(a2, "access-v2");
      assert.equal(store.get("token"), "access-v2");
      assert.equal(store.get("refresh_token"), "refresh-v2");
      assert.equal(callbackToken, "access-v2");
      assert.equal(api.defaults.headers.common["Authorization"], "Bearer access-v2");

      // Subsequent refresh (e.g., API 401 after socket refresh) must use refresh-v2, not refresh-v1
      const a3 = await refreshAccessToken();
      assert.equal(a3, "access-v3");
      assert.equal(store.get("refresh_token"), "refresh-v3");
      assert.deepEqual(seenRefreshTokens, ["refresh-v1", "refresh-v2"]);
    } finally {
      axios.post = origPost;
    }
  });

  it("deduplicates concurrent refresh calls from API 401 and Socket.IO into one HTTP request", async () => {
    store.set("refresh_token", "refresh-v1");
    let postCount = 0;
    const origPost = axios.post;
    axios.post = async () => {
      postCount++;
      await new Promise((r) => setTimeout(r, 25));
      return { data: { access: "access-shared", refresh: "refresh-shared" } };
    };

    try {
      const [t1, t2, t3] = await Promise.all([
        refreshAccessToken(),
        refreshAccessToken(),
        refreshAccessToken(),
      ]);
      assert.equal(postCount, 1);
      assert.equal(t1, "access-shared");
      assert.equal(t2, "access-shared");
      assert.equal(t3, "access-shared");
      assert.equal(store.get("refresh_token"), "refresh-shared");
    } finally {
      axios.post = origPost;
    }
  });

  it("does not expose partial state if SecureStore fails to write the rotated refresh token", async () => {
    store.set("token", "old-access");
    store.set("refresh_token", "refresh-v1");
    failRefreshWrite = true;

    let callbackCalled = false;
    registerTokenChangeCallback(() => {
      callbackCalled = true;
    });

    const origPost = axios.post;
    axios.post = async () => ({ data: { access: "access-v2", refresh: "refresh-v2" } });

    try {
      await assert.rejects(() => refreshAccessToken(), /Keychain write failed/);
      assert.equal(store.get("token"), "old-access");
      assert.equal(callbackCalled, false);
      assert.equal(api.defaults.headers.common["Authorization"], undefined);
    } finally {
      axios.post = origPost;
    }
  });

  it("distinguishes auth failures (401/403/missing token) from transient network errors", async () => {
    assert.equal(isAuthFailureError({ response: { status: 401 } }), true);
    assert.equal(isAuthFailureError({ response: { status: 403 } }), true);
    assert.equal(isAuthFailureError({ isAuthFailure: true }), true);
    assert.equal(isAuthFailureError({ code: "ERR_NETWORK" }), false);
    assert.equal(isAuthFailureError({ response: { status: 503 } }), false);

    // Missing refresh token triggers auth failure
    await assert.rejects(() => refreshAccessToken(), (err) => isAuthFailureError(err));
  });

  it("does not trigger logoutCallback on /auth/login/ or /attendance/kiosk/ 401 responses", async () => {
    let loggedOut = false;
    registerLogoutCallback(() => {
      loggedOut = true;
    });

    const responseHandler = api.interceptors.response.handlers[0].rejected;
    await assert.rejects(() =>
      responseHandler({
        config: { url: "/v1/auth/login/", headers: {} },
        response: { status: 401 },
      })
    );
    await assert.rejects(() =>
      responseHandler({
        config: { url: "/v1/attendance/kiosk/confirm", headers: {} },
        response: { status: 401 },
      })
    );
    assert.equal(loggedOut, false);
  });
});
