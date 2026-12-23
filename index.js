import { NativeModules, NativeEventEmitter, Platform } from "react-native";
import { errorResult, isNonEmptyString, isObject, normalizeCheckoutResult } from "./checkoutResult";

let QuadPayNativeSDK = NativeModules.QuadPayBridge;
console.log('NativeModules.QuadPayBridge:', QuadPayNativeSDK);

const quadpayNativeEmitter = QuadPayNativeSDK ? new NativeEventEmitter(QuadPayNativeSDK) : null;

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
  startCheckoutWithResult = (checkoutDetails, options) => {
    if (!isObject(checkoutDetails) || !isNonEmptyString(checkoutDetails.amount)) {
      return Promise.reject(makeProgrammerError("INVALID_ARGUMENT", "startCheckoutWithResult requires checkout details with a string amount"));
    }
    if (typeof QuadPayNativeSDK.startCheckoutWithResult !== "function") {
      return Promise.reject(makeProgrammerError("UNSUPPORTED", "The installed native QuadPay module does not support startCheckoutWithResult"));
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
        nativePromise = Promise.resolve(QuadPayNativeSDK.startCheckoutWithResult(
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
        (e) => finish(() => {
          // Abort/teardown free the JS slot, but the native screen stays open until the shopper
          // closes it. Starting again meanwhile is a normal flow, so report it as a failed
          // checkout instead of rejecting as programmer misuse.
          if (e && e.code === "CHECKOUT_IN_PROGRESS") {
            resolve(errorResult("", null, "CHECKOUT_FAILED", "A previous checkout is still open. Close it and try again."));
          } else {
            reject(e);
          }
        }),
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
    // Teardown also ends a pending startCheckoutWithResult attempt (as cancelled).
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
