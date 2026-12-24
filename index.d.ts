export type CheckoutErrorCode =
  | "MISSING_TOKENS"
  | "CARD_DETAILS_UNAVAILABLE"
  | "INVALID_RESULT"
  | "UNSUPPORTED_PROVIDER"
  | "CHECKOUT_FAILED"
  | "CHECKOUT_TIMEOUT"
  | "CHECKOUT_CANCELLED";

export interface CheckoutDetails {
  amount: string;
  merchantReference?: string;
  customerFirstName?: string;
  customerEmail?: string;
  customerLastName?: string;
  customerPhoneNumber?: string;
  customerAddressLine1?: string;
  customerAddressLine2?: string;
  customerPostalCode?: string;
  customerCity?: string;
  customerState?: string;
  customerCountry?: string;
  merchantFeeForPaymentPlan?: string;
  checkoutFlow?: string;
}

/** A provider token. Never contains the full card number. Do not parse, display or log `token`. */
export interface TokenizedPayment {
  type: "tokenized";
  /** Provider that issued the token, e.g. "gr4vy". */
  provider: string;
  token: string;
  /** Two digits, "01" to "12". */
  expiryMonth: string;
  /** Four digits. */
  expiryYear: string;
  brand: string;
  last4: string;
  /** Only present when your integration has been approved to receive it. */
  cvc?: string;
}

/** Virtual card details, same fields as the legacy `checkoutSuccessful` event's `card`. */
export interface RawCardPayment {
  type: "raw_card";
  card: {
    brand: string;
    cvc: string;
    expirationMonth: string;
    expirationYear: string;
    number: string;
  };
}

export type CheckoutPayment = TokenizedPayment | RawCardPayment;

export interface CheckoutCardholder {
  firstName: string;
  lastName: string;
  name: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
}

export interface CheckoutCustomer {
  firstName: string;
  lastName: string;
  address1: string;
  address2: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  email: string;
  phoneNumber: string;
}

export interface CheckoutSuccess {
  status: "success";
  /** Opaque per-attempt identifier. Quote it when contacting Zip support. */
  checkoutId: string;
  orderId: string;
  payment: CheckoutPayment;
  cardholder: CheckoutCardholder | null;
  customer: CheckoutCustomer | null;
}

export interface CheckoutError {
  status: "error";
  /** Empty string if the attempt ended before the native SDK reported an id. */
  checkoutId: string;
  /** Set only if an order was created before checkout failed. */
  orderId: string | null;
  /** `message` is safe to show the shopper. */
  error: { code: Exclude<CheckoutErrorCode, "CHECKOUT_CANCELLED">; message: string };
}

export interface CheckoutCancelled {
  status: "cancelled";
  /** Empty string if the attempt ended before the native SDK reported an id. */
  checkoutId: string;
  orderId: string | null;
  error: { code: "CHECKOUT_CANCELLED"; message: string };
}

export type CheckoutResult = CheckoutSuccess | CheckoutError | CheckoutCancelled;

export interface StartCheckoutWithResultOptions {
  /** Aborting resolves the attempt as cancelled; a later native result is ignored. */
  signal?: AbortSignal;
}

export interface QuadPayClass {
  initialize(merchantId: string, environment: string, locale: string): void;
  startVirtualCheckout(checkoutDetails: CheckoutDetails): void;
  startCheckout(checkoutDetails: CheckoutDetails): void;
  /**
   * Opt-in checkout that resolves with exactly one result. Expected failures resolve an
   * `error`/`cancelled` result. Programmer misuse (bad arguments, a checkout already in
   * progress, an outdated native module) rejects with an Error that has a `code`.
   */
  startCheckoutWithResult(
    checkoutDetails: CheckoutDetails,
    options?: StartCheckoutWithResultOptions
  ): Promise<CheckoutResult>;
  onCheckoutCancelled(handler: (event: { reason: string }) => void): void;
  onCheckoutSuccessful(handler: (event: any) => void): void;
  onCheckoutError(handler: (event: any) => void): void;
  /** Detaches legacy listeners and ends a pending startCheckoutWithResult attempt as cancelled. */
  removeListeners(): void;
}

export const QuadPay: QuadPayClass | null;
export function normalizeCheckoutResult(raw: unknown): CheckoutResult;
