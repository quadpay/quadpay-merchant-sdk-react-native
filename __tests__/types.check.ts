// Compile-time checks for index.d.ts. Run with `yarn test:types`; it has no runtime.
import { QuadPay, CheckoutResult, CheckoutDetails } from "../index";

const details: CheckoutDetails = { amount: "44.44", merchantReference: "ref" };

// @ts-expect-error amount is required
const missingAmount: CheckoutDetails = { merchantReference: "ref" };

async function usage(signal: AbortSignal) {
  const result: CheckoutResult = await QuadPay!.startCheckoutWithResult(details, { signal });

  switch (result.status) {
    case "success": {
      const orderId: string = result.orderId;
      const cardholderIsNullable: typeof result.cardholder = null;
      if (result.payment.type === "tokenized") {
        const token: string = result.payment.token;
        const cvc: string | undefined = result.payment.cvc;
        // @ts-expect-error a tokenized payment has no raw card
        result.payment.card;
      } else {
        const number: string = result.payment.card.number;
        // @ts-expect-error a raw card payment has no token
        result.payment.token;
      }
      break;
    }
    case "cancelled": {
      const code: "CHECKOUT_CANCELLED" = result.error.code;
      break;
    }
    case "error": {
      // @ts-expect-error cancellation is reported as status "cancelled", not an error code
      const impossible: "CHECKOUT_CANCELLED" = result.error.code;
      const message: string = result.error.message;
      break;
    }
  }

  // @ts-expect-error success has no `error`
  if (result.status === "success") result.error;
}
