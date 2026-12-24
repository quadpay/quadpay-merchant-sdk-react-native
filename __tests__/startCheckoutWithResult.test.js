jest.mock("react-native", () => ({
  NativeModules: { QuadPayBridge: { initialize: jest.fn(), startCheckoutWithResult: jest.fn() } },
  NativeEventEmitter: jest.fn(() => ({ removeAllListeners: jest.fn(), addListener: jest.fn() })),
  Platform: { select: (o) => o.ios },
}), { virtual: true });

import { NativeModules } from "react-native";
import { QuadPay, normalizeCheckoutResult } from "../index";

const mockNative = NativeModules.QuadPayBridge;

const details = { amount: "44.44", merchantReference: "ref" };
const tokenized = {
  type: "tokenized", provider: "gr4vy", token: "tok_1",
  expiryMonth: "01", expiryYear: "2030", brand: "visa", last4: "4242",
};
const success = (payment = tokenized, extra = {}) => ({
  status: "success", checkoutId: "c1", orderId: "o1", payment, cardholder: null, customer: null, ...extra,
});

let nativeResolve, nativeReject, nativeBusy;
beforeEach(() => {
  QuadPay.activeAttempt = null;
  mockNative.startCheckoutWithResult.mockReset();
  // Like both native bridges: one attempt at a time, until the shopper closes the screen.
  nativeBusy = false;
  mockNative.startCheckoutWithResult.mockImplementation(() => {
    if (nativeBusy) {
      return Promise.reject(Object.assign(new Error("A checkout is already in progress"), { code: "CHECKOUT_IN_PROGRESS" }));
    }
    nativeBusy = true;
    return new Promise((res, rej) => {
      nativeResolve = (v) => { nativeBusy = false; res(v); };
      nativeReject = (e) => { nativeBusy = false; rej(e); };
    });
  });
});

describe("startCheckoutWithResult", () => {
  test("forwards the 14 arguments in the legacy order", async () => {
    const p = QuadPay.startCheckoutWithResult({ ...details, checkoutFlow: "f" });
    nativeResolve(success());
    await p;
    const args = mockNative.startCheckoutWithResult.mock.calls[0];
    expect(args).toHaveLength(14);
    expect(args[0]).toBe("44.44");
    expect(args[1]).toBe("ref");
    expect(args[13]).toBe("f");
  });

  test("resolves a tokenized success with checkoutId and nullable cardholder/customer", async () => {
    const p = QuadPay.startCheckoutWithResult(details);
    nativeResolve(success(tokenized, { unknownField: 1 }));
    expect(await p).toEqual(success());
  });

  test("keeps cvc only when present and keeps raw_card fields", () => {
    expect(normalizeCheckoutResult(success({ ...tokenized, cvc: "123" })).payment.cvc).toBe("123");
    expect(normalizeCheckoutResult(success({ ...tokenized, cvc: "" })).payment).not.toHaveProperty("cvc");
    const card = { brand: "visa", cvc: "1", expirationMonth: "1", expirationYear: "2030", number: "4111" };
    expect(normalizeCheckoutResult(success({ type: "raw_card", card })).payment).toEqual({ type: "raw_card", card });
  });

  test("resolves error and cancelled results instead of rejecting", async () => {
    let p = QuadPay.startCheckoutWithResult(details);
    nativeResolve({ status: "error", checkoutId: "c1", orderId: null, error: { code: "CHECKOUT_TIMEOUT", message: "slow" } });
    expect(await p).toEqual({ status: "error", checkoutId: "c1", orderId: null, error: { code: "CHECKOUT_TIMEOUT", message: "slow" } });

    p = QuadPay.startCheckoutWithResult(details);
    nativeResolve({ status: "cancelled", checkoutId: "c2", orderId: null, error: { code: "CHECKOUT_CANCELLED", message: "x" } });
    expect((await p).status).toBe("cancelled");
  });

  test("unknown error codes map to CHECKOUT_FAILED; malformed results to INVALID_RESULT", () => {
    const e = normalizeCheckoutResult({ status: "error", checkoutId: "c", error: { code: "WEIRD", message: "m" } });
    expect(e.error.code).toBe("CHECKOUT_FAILED");
    for (const bad of [null, "x", { status: "weird" }, success({ type: "crypto" }), success(tokenized, { orderId: "" }),
      success({ ...tokenized, token: "" })]) {
      const r = normalizeCheckoutResult(bad);
      expect(r.status).toBe("error");
      expect(r.error.code).toBe("INVALID_RESULT");
    }
  });

  test("a failure reported without a checkout id resolves with an empty checkoutId", async () => {
    const p = QuadPay.startCheckoutWithResult(details);
    nativeResolve({ status: "error", checkoutId: null, orderId: null, error: { code: "CHECKOUT_FAILED", message: null } });
    const r = await p;
    expect(r.checkoutId).toBe("");
    expect(r.error.message).toBeTruthy();
  });

  test("rejects programmer misuse", async () => {
    await expect(QuadPay.startCheckoutWithResult(undefined)).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    await expect(QuadPay.startCheckoutWithResult({})).rejects.toMatchObject({ code: "INVALID_ARGUMENT" });
    const p = QuadPay.startCheckoutWithResult(details);
    await expect(QuadPay.startCheckoutWithResult(details)).rejects.toMatchObject({ code: "CHECKOUT_IN_PROGRESS" });
    nativeResolve(success());
    await p;
  });

  test("rejects when the native layer rejects, and frees the slot", async () => {
    const p = QuadPay.startCheckoutWithResult(details);
    nativeReject(Object.assign(new Error("boom"), { code: "X" }));
    await expect(p).rejects.toThrow("boom");
    const next = QuadPay.startCheckoutWithResult(details);
    nativeResolve(success());
    await next;
  });

  test("settles once: abort wins, then the late native result is ignored", async () => {
    const controller = new AbortController();
    const p = QuadPay.startCheckoutWithResult(details, { signal: controller.signal });
    controller.abort();
    nativeResolve(success());
    const r = await p;
    expect(r.status).toBe("cancelled");
    expect(r.error.code).toBe("CHECKOUT_CANCELLED");
    expect(QuadPay.activeAttempt).toBeNull();
  });

  test("an already-aborted signal resolves cancelled without calling native", async () => {
    const controller = new AbortController();
    controller.abort();
    const r = await QuadPay.startCheckoutWithResult(details, { signal: controller.signal });
    expect(r.status).toBe("cancelled");
    expect(mockNative.startCheckoutWithResult).not.toHaveBeenCalled();
  });

  test("removeListeners (teardown) cancels the pending attempt once", async () => {
    const p = QuadPay.startCheckoutWithResult(details);
    QuadPay.removeListeners();
    QuadPay.removeListeners();
    nativeResolve(success());
    expect((await p).status).toBe("cancelled");
  });

  test("a stale native result does not settle a newer attempt", async () => {
    const first = QuadPay.startCheckoutWithResult(details);
    const resolveFirst = nativeResolve;
    QuadPay.removeListeners();
    await first;
    resolveFirst(success(tokenized, { orderId: "stale" })); // shopper closed the old screen
    const second = QuadPay.startCheckoutWithResult(details);
    nativeResolve(success(tokenized, { orderId: "fresh" }));
    expect((await second).orderId).toBe("fresh");
  });

  test("retrying while the native screen of a cancelled attempt is still open resolves an error result", async () => {
    const first = QuadPay.startCheckoutWithResult(details);
    const resolveFirst = nativeResolve;
    QuadPay.removeListeners();
    await first;
    const retry = await QuadPay.startCheckoutWithResult(details); // native slot still claimed
    expect(retry.status).toBe("error");
    expect(retry.error.code).toBe("CHECKOUT_FAILED");
    resolveFirst(success());
    const next = QuadPay.startCheckoutWithResult(details); // slot free again
    nativeResolve(success());
    expect((await next).status).toBe("success");
  });
});
