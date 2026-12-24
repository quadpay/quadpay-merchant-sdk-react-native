// Pure helpers for startCheckoutWithResult: turn whatever the native layer resolved into exactly one
// CheckoutResult. Kept free of react-native imports so they can be tested on their own.

export const CHECKOUT_ERROR_CODES = [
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

export const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
export const isNonEmptyString = (v) => typeof v === "string" && v.length > 0;
const orNull = (v) => (isObject(v) ? v : null);

export const errorResult = (checkoutId, orderId, code, message) => ({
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

// // Unknown fields are dropped, malformed results become INVALID_RESULT and unknown
// error codes become CHECKOUT_FAILED.
export const normalizeCheckoutResult = (raw) => {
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
