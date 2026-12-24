package com.quadpay.sdk;

import javax.annotation.Nullable;
import java.lang.Runnable;

import android.app.Activity;
import android.os.Handler;
import android.os.Looper;
import android.content.Intent;

import com.facebook.react.bridge.ActivityEventListener;
import com.facebook.react.bridge.Promise;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.bridge.ReactMethod;
import com.facebook.react.bridge.WritableMap;
import com.facebook.react.bridge.Arguments;
import com.facebook.react.modules.core.DeviceEventManagerModule;

import com.quadpay.quadpay.QuadPay;
import com.quadpay.quadpay.QuadPayCard;
import com.quadpay.quadpay.QuadPayCustomer;
import com.quadpay.quadpay.QuadPayCardholder;
import com.quadpay.quadpay.QuadPayCheckoutDetails;
import com.quadpay.quadpay.QuadPayVirtualCheckoutDelegate;
import com.quadpay.quadpay.QuadPayCheckoutDelegate;
import com.quadpay.quadpay.QuadPayCheckoutError;
import com.quadpay.quadpay.QuadPayCheckoutResult;
import com.quadpay.quadpay.QuadPayCheckoutResultCallback;
import com.quadpay.quadpay.QuadPayTokenizedPayment;


class QuadPayBridgeSerializer {

    public static WritableMap toWritableMap(QuadPayCard c) {
        WritableMap params = Arguments.createMap();
        params.putString("brand", c.brand);
        params.putString("cvc", c.cvc);
        params.putString("expirationMonth", c.expirationMonth);
        params.putString("expirationYear", c.expirationYear);
        params.putString("number", c.number);
        return params;
    }

    public static WritableMap toWritableMap(QuadPayCardholder c) {
        WritableMap params = Arguments.createMap();
        params.putString("firstName", c.firstName);
        params.putString("lastName", c.lastName);
        params.putString("addressLine1", c.addressLine1);
        params.putString("addressLine2", c.addressLine2);
        params.putString("city", c.city);
        params.putString("name", c.name);
        params.putString("postalCode", c.postalCode);
        params.putString("state", c.state);
        params.putString("country", c.country);
        return params;
    }

    public static WritableMap toWritableMap(QuadPayCustomer c) {
        WritableMap params = Arguments.createMap();
        params.putString("firstName", c.firstName);
        params.putString("lastName", c.lastName);
        params.putString("address1", c.address1);
        params.putString("address2", c.address2);
        params.putString("city", c.city);
        params.putString("state", c.state);
        params.putString("postalCode", c.postalCode);
        params.putString("country", c.country);
        params.putString("email", c.email);
        params.putString("phoneNumber", c.phoneNumber);
        return params;
    }

    public static WritableMap toWritableMap(QuadPayTokenizedPayment p) {
        WritableMap params = Arguments.createMap();
        params.putString("type", "tokenized");
        params.putString("provider", p.getProvider());
        params.putString("token", p.getToken());
        params.putString("expiryMonth", p.getExpiryMonth());
        params.putString("expiryYear", p.getExpiryYear());
        params.putString("brand", p.getBrand());
        params.putString("last4", p.getLast4());
        if (p.getCvc() != null) {
            params.putString("cvc", p.getCvc());
        }
        return params;
    }

    /** A checkout that did not succeed, in the shape of the JS CheckoutResult. */
    public static WritableMap failureMap(String checkoutId, String orderId, String code, String message) {
        WritableMap params = Arguments.createMap();
        params.putString("status", "CHECKOUT_CANCELLED".equals(code) ? "cancelled" : "error");
        params.putString("checkoutId", checkoutId);
        params.putString("orderId", orderId);
        WritableMap error = Arguments.createMap();
        error.putString("code", code);
        error.putString("message", message);
        params.putMap("error", error);
        return params;
    }

    /** Maps the native v2 result to the JS CheckoutResult. Never includes secrets in errors. */
    public static WritableMap toWritableMap(QuadPayCheckoutResult r) {
        if (r.getStatus() != QuadPayCheckoutResult.Status.SUCCESS) {
            QuadPayCheckoutError e = r.getError();
            // The SDK's cancelled() result has no error object, so decide by status first.
            boolean cancelled = r.getStatus() == QuadPayCheckoutResult.Status.CANCELLED;
            String code = cancelled ? "CHECKOUT_CANCELLED"
                    : e != null && e.getCode() != null ? e.getCode().name() : "CHECKOUT_FAILED";
            String message = e != null ? e.getMessage() : null;
            return failureMap(r.getCheckoutId(), r.getOrderId(), code, message);
        }
        WritableMap params = Arguments.createMap();
        params.putString("status", "success");
        params.putString("checkoutId", r.getCheckoutId());
        params.putString("orderId", r.getOrderId());
        WritableMap payment;
        if (r.getTokenizedPayment() != null) {
            payment = toWritableMap(r.getTokenizedPayment());
        } else if (r.getRawCard() != null) {
            payment = Arguments.createMap();
            payment.putString("type", "raw_card");
            payment.putMap("card", toWritableMap(r.getRawCard()));
        } else {
            return failureMap(r.getCheckoutId(), r.getOrderId(), "INVALID_RESULT", null);
        }
        params.putMap("payment", payment);
        if (r.getCardholder() != null) {
            params.putMap("cardholder", toWritableMap(r.getCardholder()));
        } else {
            params.putNull("cardholder");
        }
        if (r.getCustomer() != null) {
            params.putMap("customer", toWritableMap(r.getCustomer()));
        } else {
            params.putNull("customer");
        }
        return params;
    }
}

public class QuadPayBridgeModule extends ReactContextBaseJavaModule implements ActivityEventListener, QuadPayVirtualCheckoutDelegate, QuadPayCheckoutDelegate {

    boolean isVirtual;
    ReactApplicationContext mReactContext;
    // The promise of the startCheckoutWithResult attempt in flight, if any. Guarded by this.
    private Promise pendingResultPromise;

    public QuadPayBridgeModule(ReactApplicationContext reactContext) {
        super(reactContext);
        reactContext.addActivityEventListener(this);
        this.mReactContext = reactContext;
        this.isVirtual = false;
    }

    private void sendEvent(String eventName, @Nullable WritableMap params) {
        mReactContext
                .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
                .emit(eventName, params);
    }

    @Override
    public String getName() {
        return "QuadPayBridge";
    }

    @ReactMethod
    public void addListener(String eventName) {
        // Required for NativeEventEmitter
    }

    @ReactMethod
    public void removeListeners(Integer count) {
        // Required for NativeEventEmitter
    }

    @Override
    public void onNewIntent(Intent intent) {
    }

    @Override
    public void onActivityResult(Activity activity, int requestCode, int resultCode, Intent data) {
        if (this.isVirtual) {
            if (QuadPay.handleQuadPayActivityResults(
                    (QuadPayVirtualCheckoutDelegate)this,
                    requestCode,
                    resultCode,
                    data
            )) {
                return;
            }
        } else {
            if (QuadPay.handleQuadPayActivityResults(
                    (QuadPayCheckoutDelegate)this,
                    requestCode,
                    resultCode,
                    data
            )) {
                return;
            }
        }
    }

    @ReactMethod
    public void initialize(String merchantId, String env, String locale) {
        QuadPay.initialize(new QuadPay.Configuration.Builder(merchantId)
                .setEnvironment(QuadPay.Environment.valueOf(env))
                .setLocale(QuadPay.Locale.valueOf(locale))
                .build()
        );
    }

    @ReactMethod
    public void startCheckout(
            String amount,
            String merchantReference,
            String customerFirstName,
            String customerEmail,
            String customerLastName,
            String customerPhoneNumber,
            String customerAddressLine1,
            String customerAddressLine2,
            String customerPostalCode,
            String customerCity,
            String customerState,
            String customerCountry,
            String merchantFeeForPaymentPlan,
            String checkoutFlow
    ) {
        this.isVirtual = false;
        final QuadPayCheckoutDetails details = new QuadPayCheckoutDetails();
        details.amount = amount;
        details.merchantReference = merchantReference;
        details.customerFirstName = customerFirstName;
        details.customerEmail = customerEmail;
        details.customerLastName = customerLastName;
        details.customerPhoneNumber = customerPhoneNumber;
        details.customerAddressLine1 = customerAddressLine1;
        details.customerAddressLine2 = customerAddressLine2;
        details.customerPostalCode = customerPostalCode;
        details.customerCity = customerCity;
        details.customerState = customerState;
        details.customerCountry = customerCountry;
        details.merchantFeeForPaymentPlan = merchantFeeForPaymentPlan;
        details.checkoutFlow = checkoutFlow;

        new Handler(Looper.getMainLooper()).post(new Runnable() {
            @Override
            public void run() {
                QuadPay.startCheckout(getCurrentActivity(), details);
            }
        });
    }

    @ReactMethod
    public void startVirtualCheckout(
            String amount,
            String merchantReference,
            String customerFirstName,
            String customerEmail,
            String customerLastName,
            String customerPhoneNumber,
            String customerAddressLine1,
            String customerAddressLine2,
            String customerPostalCode,
            String customerCity,
            String customerState,
            String customerCountry,
            String merchantFeeForPaymentPlan,
            String checkoutFlow
    ) {
        this.isVirtual = true;
        final QuadPayCheckoutDetails details = new QuadPayCheckoutDetails();
        details.amount = amount;
        details.merchantReference = merchantReference;
        details.customerFirstName = customerFirstName;
        details.customerEmail = customerEmail;
        details.customerLastName = customerLastName;
        details.customerPhoneNumber = customerPhoneNumber;
        details.customerAddressLine1 = customerAddressLine1;
        details.customerAddressLine2 = customerAddressLine2;
        details.customerPostalCode = customerPostalCode;
        details.customerCity = customerCity;
        details.customerState = customerState;
        details.customerCountry = customerCountry;
        details.merchantFeeForPaymentPlan = merchantFeeForPaymentPlan;
        details.checkoutFlow = checkoutFlow;

        new Handler(Looper.getMainLooper()).post(new Runnable() {
            @Override
            public void run() {
                QuadPay.startVirtualCheckout(getCurrentActivity(), details);
            }
        });
    }

    private synchronized boolean claimResultSlot(Promise promise) {
        if (pendingResultPromise != null) {
            return false;
        }
        pendingResultPromise = promise;
        return true;
    }

    /** Settles the in-flight attempt at most once; stale or duplicate calls do nothing. */
    private void settleResult(Promise promise, WritableMap result) {
        synchronized (this) {
            if (pendingResultPromise != promise) {
                return;
            }
            pendingResultPromise = null;
        }
        promise.resolve(result);
    }

    @Override
    public void onCatalystInstanceDestroy() {
        synchronized (this) {
            pendingResultPromise = null; // the JS side is gone; nothing left to settle
        }
        super.onCatalystInstanceDestroy();
    }

    @ReactMethod
    public void startCheckoutWithResult(
            String amount,
            String merchantReference,
            String customerFirstName,
            String customerEmail,
            String customerLastName,
            String customerPhoneNumber,
            String customerAddressLine1,
            String customerAddressLine2,
            String customerPostalCode,
            String customerCity,
            String customerState,
            String customerCountry,
            String merchantFeeForPaymentPlan,
            String checkoutFlow,
            final Promise promise
    ) {
        if (!claimResultSlot(promise)) {
            promise.reject("CHECKOUT_IN_PROGRESS", "A checkout is already in progress");
            return;
        }
        final QuadPayCheckoutDetails details = new QuadPayCheckoutDetails();
        details.amount = amount;
        details.merchantReference = merchantReference;
        details.customerFirstName = customerFirstName;
        details.customerEmail = customerEmail;
        details.customerLastName = customerLastName;
        details.customerPhoneNumber = customerPhoneNumber;
        details.customerAddressLine1 = customerAddressLine1;
        details.customerAddressLine2 = customerAddressLine2;
        details.customerPostalCode = customerPostalCode;
        details.customerCity = customerCity;
        details.customerState = customerState;
        details.customerCountry = customerCountry;
        details.merchantFeeForPaymentPlan = merchantFeeForPaymentPlan;
        details.checkoutFlow = checkoutFlow;

        new Handler(Looper.getMainLooper()).post(new Runnable() {
            @Override
            public void run() {
                Activity activity = getCurrentActivity();
                if (activity == null) {
                    settleResult(promise, QuadPayBridgeSerializer.failureMap(
                            null /* no checkout was started: report no id */, null, "CHECKOUT_FAILED", "Checkout could not be completed."));
                    return;
                }
                try {
                    QuadPay.startVirtualCheckoutV2(activity, details, new QuadPayCheckoutResultCallback() {
                        @Override
                        public void onResult(QuadPayCheckoutResult result) {
                            WritableMap map;
                            try {
                                map = QuadPayBridgeSerializer.toWritableMap(result);
                            } catch (RuntimeException e) {
                                map = QuadPayBridgeSerializer.failureMap(
                                        result.getCheckoutId(), null, "INVALID_RESULT", null);
                            }
                            settleResult(promise, map);
                        }
                    });
                } catch (RuntimeException e) {
                    settleResult(promise, QuadPayBridgeSerializer.failureMap(
                            null /* no checkout was started: report no id */, null, "CHECKOUT_FAILED", "Checkout could not be completed."));
                }
            }
        });
    }

    @Override
    public void checkoutCancelled(String reason) {
        if (reason == null) {
            reason = "(no reason given)";
        }
        WritableMap params = Arguments.createMap();
        params.putString("reason", reason);
        sendEvent("checkoutCancelled", params);
    }

    @Override
    public void checkoutSuccessful(QuadPayCard card, QuadPayCardholder cardholder, QuadPayCustomer customer, String orderId) {
        WritableMap params = Arguments.createMap();
        params.putMap("card", QuadPayBridgeSerializer.toWritableMap(card));
        params.putMap("cardholder", QuadPayBridgeSerializer.toWritableMap(cardholder));
        params.putMap("customer", QuadPayBridgeSerializer.toWritableMap(customer));
        params.putString("orderId", orderId);
        sendEvent("checkoutSuccessful", params);
    }

    @Override
    public void checkoutSuccessful(String orderId, QuadPayCustomer customer) {
        WritableMap params = Arguments.createMap();
        params.putString("orderId", orderId);
        params.putMap("customer", QuadPayBridgeSerializer.toWritableMap(customer));
        sendEvent("checkoutSuccessful", params);
    }

    @Override
    public void checkoutError(String error) {
        WritableMap params = Arguments.createMap();
        params.putString("eventProperty", "someValue");
        sendEvent("checkoutError", params);
    }
}
