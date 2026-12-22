import { NativeModules, NativeEventEmitter, Platform } from "react-native";

let QuadPayNativeSDK = NativeModules.QuadPayBridge;
console.log('NativeModules.QuadPayBridge:', QuadPayNativeSDK);

const quadpayNativeEmitter = QuadPayNativeSDK ? new NativeEventEmitter(QuadPayNativeSDK) : null;

const CHECKOUT_ERROR_CODES = [
  "MISSING_TOKENS",
  "CARD_DETAILS_UNAVAILABLE",
  "INVALID_RESULT",
  "UNSUPPORTED_PROVIDER",
  "CHECKOUT_FAILED",
  "CHECKOUT_TIMEOUT",
  "CHECKOUT_CANCELLED",
];

const DEFAULT_ERROR_MESSAGES = {
  INVALID_RESULT: "Checkout returned a result that could not be read.",
  CHECKOUT_FAILED: "Checkout could not be completed.",
  CHECKOUT_CANCELLED: "Checkout was cancelled.",
};

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.length > 0;
const orNull = (v) => (isObject(v) ? v : null);

const errorResult = (checkoutId, orderId, code, message) => ({
  status: code === "CHECKOUT_CANCELLED" ? "cancelled" : "error",
  checkoutId: typeof checkoutId === "string" ? checkoutId : "",
  orderId: isNonEmptyString(orderId) ? orderId : null,
  error: {
    code,
    message: isNonEmptyString(message) ? message : DEFAULT_ERROR_MESSAGES[code] || DEFAULT_ERROR_MESSAGES.CHECKOUT_FAILED,
  },
});

const normalizePayment = (p) => {
  if (!isObject(p)) return null;
  if (p.type === "tokenized") {
    if (![p.provider, p.token, p.expiryMonth, p.expiryYear, p.brand, p.last4].every(isNonEmptyString)) return null;
    const payment = {
      type: "tokenized",
      provider: p.provider,
      token: p.token,
      expiryMonth: p.expiryMonth,
      expiryYear: p.expiryYear,
      brand: p.brand,
      last4: p.last4,
    };
    if (isNonEmptyString(p.cvc)) payment.cvc = p.cvc;
    return payment;
  }
  if (p.type === "raw_card" && isObject(p.card)) {
    const c = p.card;
    return {
      type: "raw_card",
      card: {
        brand: c.brand,
        cvc: c.cvc,
        expirationMonth: c.expirationMonth,
        expirationYear: c.expirationYear,
        number: c.number,
      },
    };
  }
  return null;
};

// Turns whatever the native layer resolved into exactly one CheckoutResult.
// Unknown fields are dropped, malformed results become INVALID_RESULT and unknown
// error codes become CHECKOUT_FAILED.
const normalizeCheckoutResult = (raw) => {
  if (!isObject(raw)) return errorResult("", null, "INVALID_RESULT");
  const checkoutId = typeof raw.checkoutId === "string" ? raw.checkoutId : "";
  if (raw.status === "success") {
    const payment = normalizePayment(raw.payment);
    if (!isNonEmptyString(raw.orderId) || !payment) {
      return errorResult(checkoutId, raw.orderId, "INVALID_RESULT");
    }
    return {
      status: "success",
      checkoutId,
      orderId: raw.orderId,
      payment,
      cardholder: orNull(raw.cardholder),
      customer: orNull(raw.customer),
    };
  }
  if (raw.status === "error" || raw.status === "cancelled") {
    const e = isObject(raw.error) ? raw.error : {};
    let code = CHECKOUT_ERROR_CODES.indexOf(e.code) >= 0 ? e.code : "CHECKOUT_FAILED";
    if (raw.status === "cancelled") code = "CHECKOUT_CANCELLED";
    return errorResult(checkoutId, raw.orderId, code, e.message);
  }
  return errorResult(checkoutId, null, "INVALID_RESULT");
};

const makeProgrammerError = (code, message) => {
  const error = new Error(message);
  error.code = code;
  return error;
};

class QuadPayClass {
  activeAttempt = null;

  initialize = (merchantId, environment, locale) => {
    let env = Platform.select({
      ios: environment.toLowerCase(),
      android: environment.toUpperCase()
    });
    QuadPayNativeSDK.initialize(merchantId, env, locale);
  };

  startVirtualCheckout = (checkoutDetails) => {
    QuadPayNativeSDK.startVirtualCheckout(
      checkoutDetails.amount,
      checkoutDetails.merchantReference,
      checkoutDetails.customerFirstName,
      checkoutDetails.customerEmail,
      checkoutDetails.customerLastName,
      checkoutDetails.customerPhoneNumber,
      checkoutDetails.customerAddressLine1,
      checkoutDetails.customerAddressLine2,
      checkoutDetails.customerPostalCode,
      checkoutDetails.customerCity,
      checkoutDetails.customerState,
      checkoutDetails.customerCountry,
      checkoutDetails.merchantFeeForPaymentPlan,
      checkoutDetails.checkoutFlow,
    );
  };

  startCheckout = (checkoutDetails) => {
    QuadPayNativeSDK.startCheckout(
      checkoutDetails.amount,
      checkoutDetails.merchantReference,
      checkoutDetails.customerFirstName,
      checkoutDetails.customerEmail,
      checkoutDetails.customerLastName,
      checkoutDetails.customerPhoneNumber,
      checkoutDetails.customerAddressLine1,
      checkoutDetails.customerAddressLine2,
      checkoutDetails.customerPostalCode,
      checkoutDetails.customerCity,
      checkoutDetails.customerState,
      checkoutDetails.customerCountry,
      checkoutDetails.merchantFeeForPaymentPlan,
      checkoutDetails.checkoutFlow,
    );
  };

  /**
   * Opt-in checkout that resolves with exactly one CheckoutResult (success, error or
   * cancelled). Expected checkout failures resolve an error/cancelled result; only
   * programmer misuse (bad arguments, a checkout already in progress, outdated native
   * module) rejects. Does not use the legacy onCheckout* listeners.
   *
   * Pass options.signal (AbortSignal) to give up on the attempt. The promise then
   * resolves as cancelled and any later native result for it is ignored.
   */
  startCheckoutV2 = (checkoutDetails, options) => {
    if (!isObject(checkoutDetails) || !isNonEmptyString(checkoutDetails.amount)) {
      return Promise.reject(makeProgrammerError("INVALID_ARGUMENT", "startCheckoutV2 requires checkout details with a string amount"));
    }
    if (typeof QuadPayNativeSDK.startCheckoutV2 !== "function") {
      return Promise.reject(makeProgrammerError("UNSUPPORTED", "The installed native QuadPay module does not support startCheckoutV2"));
    }
    if (this.activeAttempt) {
      return Promise.reject(makeProgrammerError("CHECKOUT_IN_PROGRESS", "A checkout is already in progress"));
    }
    const signal = options && options.signal;

    return new Promise((resolve, reject) => {
      const attempt = { settled: false, onAbort: null };
      const finish = (settle) => {
        if (attempt.settled) return; // native result, abort and teardown settle once
        attempt.settled = true;
        if (this.activeAttempt === attempt) this.activeAttempt = null;
        if (signal && attempt.onAbort && signal.removeEventListener) {
          signal.removeEventListener("abort", attempt.onAbort);
        }
        settle();
      };
      attempt.cancel = () => finish(() => resolve(errorResult("", null, "CHECKOUT_CANCELLED")));
      this.activeAttempt = attempt;

      if (signal) {
        if (signal.aborted) {
          attempt.cancel();
          return;
        }
        if (signal.addEventListener) {
          attempt.onAbort = attempt.cancel;
          signal.addEventListener("abort", attempt.onAbort);
        }
      }

      let nativePromise;
      try {
        nativePromise = Promise.resolve(QuadPayNativeSDK.startCheckoutV2(
          checkoutDetails.amount,
          checkoutDetails.merchantReference,
          checkoutDetails.customerFirstName,
          checkoutDetails.customerEmail,
          checkoutDetails.customerLastName,
          checkoutDetails.customerPhoneNumber,
          checkoutDetails.customerAddressLine1,
          checkoutDetails.customerAddressLine2,
          checkoutDetails.customerPostalCode,
          checkoutDetails.customerCity,
          checkoutDetails.customerState,
          checkoutDetails.customerCountry,
          checkoutDetails.merchantFeeForPaymentPlan,
          checkoutDetails.checkoutFlow,
        ));
      } catch (e) {
        finish(() => reject(e));
        return;
      }
      nativePromise.then(
        (raw) => finish(() => resolve(normalizeCheckoutResult(raw))),
        (e) => finish(() => reject(e)),
      );
    });
  };

  onCheckoutCancelled(handler) {
    if (quadpayNativeEmitter) {
      quadpayNativeEmitter.removeAllListeners("checkoutCancelled");
      this.checkoutCancelledListener = quadpayNativeEmitter.addListener("checkoutCancelled", handler);
    }
  }

  onCheckoutSuccessful(handler) {
    if (quadpayNativeEmitter) {
      quadpayNativeEmitter.removeAllListeners("checkoutSuccessful");
      this.checkoutSuccessfulListener = quadpayNativeEmitter.addListener("checkoutSuccessful", handler);
    }
  }

  onCheckoutError(handler) {
    if (quadpayNativeEmitter) {
      quadpayNativeEmitter.removeAllListeners("checkoutError");
      this.checkoutErrorListener = quadpayNativeEmitter.addListener("checkoutError", handler);
    }
  }

  removeListeners() {
    // Teardown also ends a pending startCheckoutV2 attempt (as cancelled).
    if (this.activeAttempt) {
      this.activeAttempt.cancel();
    }
    if (quadpayNativeEmitter) {
      if (this.checkoutCancelledListener) {
        this.checkoutCancelledListener.remove();
        this.checkoutCancelledListener = null;
      }
      if (this.checkoutSuccessfulListener) {
        this.checkoutSuccessfulListener.remove();
        this.checkoutSuccessfulListener = null;
      }
      if (this.checkoutErrorListener) {
        this.checkoutErrorListener.remove();
        this.checkoutErrorListener = null;
      }
    }
  }
}

let QuadPay = null;

if (QuadPayNativeSDK) {
  QuadPay = new QuadPayClass();
} else {
  console.error('QuadPayBridge module is not defined');
}

export { QuadPay, normalizeCheckoutResult };
