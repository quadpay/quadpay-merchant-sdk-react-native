QuadPay SDK
==============

The QuadPay SDK enables you to offer buy-now-pay-later functionality in your iOS app!

See:
https://docs.quadpay.com/docs/mobile-sdk-ios
https://docs.quadpay.com/docs/mobile-sdk-android

for details about what the native implementation looks like

Installation
============

The QuadPay SDK requires react-native >0.59 and uses autolinking -- no extra steps required.


Standard Checkout Example
=======

```
import { QuadPay } from "quadpay-merchant-sdk-react-native";

...

// Be sure to init the QuadPay library before making any calls!
merchantId = "44444444-4444-4444-4444-444444444444";

// Be sure to make sure your Merchant ID is for the correct environment!
environment = "SANDBOX"; // "SANDBOX" or "PRODUCTION"

locale = "US";
QuadPay.initialize(merchantId, environment, locale);

// Add details about the customer and their order
//  these will be used to autofill fields during the QuadPay checkout
order = {
  amount: "44.44",
  merchantReference: "custom-order-id",
  customerFirstName: "Quincy",
  customerEmail: "<use a unique email>@<test>.com",
  customerLastName: "Payman",
  customerPhoneNumber: "+14076901147",
  customerAddressLine1: "240 Meeker Ave",
  customerAddressLine2: "Apt 35",
  customerPostalCode: "11211",
  customerCity: "Brooklyn",
  customerState: "NY",
  customerCountry: "US",
  merchantFeeForPaymentPlan: "0",
};

// Register callbacks with the QuadPay library -- these will fire when the customer
//  completes or cancels checkout
//  There is no need to "unregister" any of the callbacks
QuadPay.onCheckoutSuccessful(successfulCheckout => console.log(successfulCheckout));
// The user has completed checkout -- successfulCheckout.orderId must be used to confirm the transaction from the backend


// Handle edge cases
QuadPay.onCheckoutCancelled(reason => console.log(reason));
QuadPay.onCheckoutError(errorMessage => console.log(errorMessage));

// Open the QuadPay checkout view
QuadPay.startCheckout(order);

```


Virtual Checkout Example
=======

```
import { QuadPay } from "quadpay-merchant-sdk-react-native";

...

// Be sure to init the QuadPay library before making any calls!
merchantId = "44444444-4444-4444-4444-444444444444";

// Be sure to make sure your Merchant ID is for the correct environment!
environment = "SANDBOX"; // "SANDBOX" or "PRODUCTION"

locale = "US";
QuadPay.initialize(merchantId, environment, locale);

// Add details about the customer and their order
//  these will be used to autofill fields during the QuadPay checkout
order = {
  amount: "44.44",
  merchantReference: "custom-order-id",
  customerFirstName: "Quincy",
  customerEmail: "<use a unique email>@<test>.com",
  customerLastName: "Payman",
  customerPhoneNumber: "+14076901147",
  customerAddressLine1: "240 Meeker Ave",
  customerAddressLine2: "Apt 35",
  customerPostalCode: "11211",
  customerCity: "Brooklyn",
  customerState: "NY",
  customerCountry: "US",
  merchantFeeForPaymentPlan: "0",
};

// Register callbacks with the QuadPay library -- these will fire when the customer
//  completes or cancels checkout
//  There is no need to "unregister" any of the callbacks
QuadPay.onCheckoutSuccessful(successfulCheckout => console.log(successfulCheckout));
// Submit the card and cardholder details through your standard payment processor!

// Handle edge cases
QuadPay.onCheckoutCancelled(reason => console.log(reason));
QuadPay.onCheckoutError(errorMessage => console.log(errorMessage));

// Open the QuadPay checkout view
QuadPay.startVirtualCheckout(order);

```

Checkout V2 (tokenized payments)
=======

`startCheckoutWithResult` is an opt-in API that returns a `Promise<CheckoutResult>` instead of using the
`onCheckout*` listeners. The existing `startCheckout` / `startVirtualCheckout` APIs and events are unchanged.
TypeScript types (`CheckoutResult`, `TokenizedPayment`, ...) are exported from `index.d.ts`.

```
import { QuadPay } from "quadpay-merchant-sdk-react-native";

QuadPay.initialize(merchantId, environment, locale);

const result = await QuadPay.startCheckoutWithResult(order); // same `order` as above

switch (result.status) {
  case "success":
    // result.checkoutId - quote it when contacting Zip support
    // result.orderId, result.cardholder (or null), result.customer (or null)
    if (result.payment.type === "tokenized") {
      // provider, token, expiryMonth ("01"-"12"), expiryYear, brand, last4 and, only if
      // your integration is approved for it, cvc. Never log or parse `token`.
      submitToProcessor(result.payment);
    } else {
      // result.payment.card: brand, cvc, expirationMonth, expirationYear, number
    }
    break;
  case "cancelled": // the shopper closed checkout
  case "error": // result.error.code is one of MISSING_TOKENS, CARD_DETAILS_UNAVAILABLE,
                // INVALID_RESULT, UNSUPPORTED_PROVIDER, CHECKOUT_FAILED, CHECKOUT_TIMEOUT
                // result.error.message is safe to show the shopper
    break;
}
```

- Expected failures (including cancellation) **resolve** an `error` / `cancelled` result. Programmer misuse
  (missing `amount`, a checkout already in progress, an outdated native module) **rejects** with an `Error`
  whose `code` is `INVALID_ARGUMENT`, `CHECKOUT_IN_PROGRESS` or `UNSUPPORTED`.
- The promise settles exactly once. Pass `{ signal }` (an `AbortSignal`) to give up on an attempt; it then resolves as
  `cancelled` and a late native result is ignored. `QuadPay.removeListeners()` (call it on unmount) does the same
  for a pending attempt. Note the native checkout screen cannot be closed programmatically; the shopper dismisses it.
  If you start again while that screen is still open, the promise resolves an `error` result (`CHECKOUT_FAILED`)
  rather than rejecting. If the attempt ended before the native SDK reported an id, `checkoutId` is `""`.
- Uses the v2 gateway flow (`mobile/virtual/v2/authorize`), which must be deployed before merchants adopt it.

Native dependencies
=======

| Platform | Dependency | Notes |
| --- | --- | --- |
| Android | `com.quadpay:quadpay:0.8.7` (Maven Central) | |
| iOS | `QuadPaySDK` `1.4.0-beta.1` | Requires iOS 15.6+. Not yet on CocoaPods trunk (latest there is 1.2.0), so add this to your `Podfile` until it is published: `pod 'QuadPaySDK', :git => 'https://github.com/quadpay/quadpay-merchant-sdk-ios.git', :tag => '1.4.0-beta.1'` |

Widget Example
=======
```

import  ZipWidget  from "quadpay-merchant-sdk-react-native/ZipWidget";

...

<ZipWidget
  alignment="center"
  size="100"
  logoSize="140"
  isMFPPMerchant="true"
  merchantId="9f7c8dcc-a546-45e4-a789-b65055abe0db"
  max="20"
  amount="30"
  colorPrice="#BB361A"
/>

```

Payment Widget Example
=======
```

import ZipPaymentWidget from 'quadpay-merchant-sdk-react-native/ZipPaymentWidget'

...

<ZipPaymentWidget
  amount="100"
  isMFPPMerchant ="true"
  learnMoreUrl ={learnMoreUrl}
/>

```