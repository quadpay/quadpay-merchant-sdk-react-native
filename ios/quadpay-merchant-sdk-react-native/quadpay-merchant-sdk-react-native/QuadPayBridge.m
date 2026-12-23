
#import "QuadPayBridge.h"
#import <QuadPaySDK/QuadPaySDK.h>
#import <React/RCTUtils.h>

@interface QuadPayBridge () <RCTBridgeModule, QuadPayVirtualCheckoutDelegate, QuadPayCheckoutDelegate>

// Identifies the startCheckoutWithResult attempt in flight, if any. Guarded by @synchronized(self).
@property (nonatomic, strong) id pendingResultAttempt;

@end

static id QPOrNull(id value) {
  return value ?: [NSNull null];
}

static NSString *QPString(id value) {
  if ([value isKindOfClass:[NSString class]]) { return value; }
  if ([value isKindOfClass:[NSNumber class]]) { return [value stringValue]; }
  return @"";
}

static NSDictionary *QPFailure(NSString *checkoutId, NSString *orderId, NSString *code, NSString *message) {
  return @{
    @"status": [code isEqualToString:@"CHECKOUT_CANCELLED"] ? @"cancelled" : @"error",
    @"checkoutId": QPOrNull(checkoutId),
    @"orderId": QPOrNull(orderId),
    @"error": @{ @"code": code, @"message": QPOrNull(message) }
  };
}

static NSDictionary *QPCardholderDict(QuadPayCardholder *c) {
  return @{
    @"firstName": QPString(c.firstName), @"lastName": QPString(c.lastName),
    @"addressLine1": QPString(c.addressLine1), @"addressLine2": QPString(c.addressLine2),
    @"city": QPString(c.city), @"name": QPString(c.name), @"postalCode": QPString(c.postalCode),
    @"state": QPString(c.state), @"country": QPString(c.country)
  };
}

static NSDictionary *QPCustomerDict(QuadPayCustomer *c) {
  return @{
    @"firstName": QPString(c.firstName), @"lastName": QPString(c.lastName),
    @"address1": QPString(c.address1), @"address2": QPString(c.address2),
    @"city": QPString(c.city), @"state": QPString(c.state), @"postalCode": QPString(c.postalCode),
    @"country": QPString(c.country), @"email": QPString(c.email), @"phoneNumber": QPString(c.phoneNumber)
  };
}

/// Maps the native v2 result to the JS CheckoutResult. Never puts secrets in errors.
static NSDictionary *QPResultDict(QuadPayCheckoutResult *r) {
  if (r.outcome != QuadPayCheckoutOutcomeSuccess) {
    return QPFailure(r.checkoutId, r.orderId, r.error.code ?: QuadPayCheckoutErrorCodeCheckoutFailed, r.error.message);
  }
  NSDictionary *payment = nil;
  if (r.payment.type == QuadPayCheckoutPaymentTypeTokenized && r.payment.tokenized) {
    QuadPayTokenizedPayment *t = r.payment.tokenized;
    NSMutableDictionary *d = [@{
      @"type": @"tokenized", @"provider": QPString(t.provider), @"token": QPString(t.token),
      @"expiryMonth": QPString(t.expiryMonth), @"expiryYear": QPString(t.expiryYear),
      @"brand": QPString(t.brand), @"last4": QPString(t.last4)
    } mutableCopy];
    if (t.cvc) { d[@"cvc"] = t.cvc; }
    payment = d;
  } else if (r.payment.type == QuadPayCheckoutPaymentTypeRawCard && r.payment.card) {
    QuadPayCard *card = r.payment.card;
    payment = @{ @"type": @"raw_card", @"card": @{
      @"brand": QPString(card.brand), @"cvc": QPString(card.cvc),
      @"expirationMonth": QPString(card.expirationMonth), @"expirationYear": QPString(card.expirationYear),
      @"number": QPString(card.number)
    } };
  }
  if (!payment || !r.orderId) {
    return QPFailure(r.checkoutId, r.orderId, QuadPayCheckoutErrorCodeInvalidResult, nil);
  }
  return @{
    @"status": @"success",
    @"checkoutId": QPString(r.checkoutId),
    @"orderId": QPString(r.orderId),
    @"payment": payment,
    @"cardholder": r.cardholder ? QPCardholderDict(r.cardholder) : [NSNull null],
    @"customer": r.customer ? QPCustomerDict(r.customer) : [NSNull null]
  };
}

@implementation QuadPayBridge
RCT_EXPORT_MODULE();

bool hasListeners;

-(void)startObserving {
    hasListeners = YES;
}
-(void)stopObserving {
    hasListeners = NO;
}

- (NSArray<NSString *> *)supportedEvents {
    return @[
      @"checkoutCancelled",
      @"checkoutError",
      @"checkoutSuccessful"
    ];
}

- (void)didFailWithError:(QuadPayVirtualCheckoutViewController*)viewController error:(nonnull NSString *)error {
  [viewController dismissViewControllerAnimated:true completion:^ {
    if (hasListeners) {
      [self sendEventWithName:@"checkoutError" body:@{@"error": [error length] >0 ? error : @""}];
    }
  }];
}

- (void)checkoutCancelled:(QuadPayVirtualCheckoutViewController*)viewController reason:(NSString *)reason {
    [viewController dismissViewControllerAnimated:true completion:^ {
      if (hasListeners) {
        [self sendEventWithName:@"checkoutCancelled" body:@{@"reason": [reason length] >0 ? reason : @""}];
      }
    }];
}

- (void)checkoutSuccessful:(nonnull QuadPayCheckoutViewController *)viewController orderId:(nonnull NSString *)orderId customer:(nonnull QuadPayCustomer *)customer {
  [viewController dismissViewControllerAnimated:true completion:^ {
    if (hasListeners) {
      NSDictionary *body = @{
          @"orderId": orderId,
          @"customer": @{
              @"firstName": customer.firstName,
              @"lastName": customer.lastName,
              @"address1": customer.address1,
              @"address2": customer.address2,
              @"city": customer.city,
              @"state": customer.state,
              @"postalCode": customer.postalCode,
              @"country": customer.country,
              @"email": customer.email,
              @"phoneNumber": customer.phoneNumber
          }
        };
      [self sendEventWithName:@"checkoutSuccessful" body:body];
    }
  }];
}


- (void) checkoutSuccessful:(QuadPayVirtualCheckoutViewController*)viewController card:(nonnull QuadPayCard *)card cardholder:(nonnull QuadPayCardholder *)cardholder customer:(nonnull QuadPayCustomer *)customer orderId:(nonnull NSString *)orderId {
    [viewController dismissViewControllerAnimated:true completion:^ {
      if (hasListeners) {
        NSDictionary *body = @{
          @"card": @{
              @"brand": card.brand,
              @"cvc": card.cvc,
              @"expirationMonth": card.expirationMonth,
              @"expirationYear": card.expirationYear,
              @"number": card.number
          },
          @"cardholder": @{
              @"firstName": cardholder.firstName,
              @"lastName": cardholder.lastName,
              @"addressLine1": cardholder.addressLine1,
              @"addressLine2": cardholder.addressLine2,
              @"city": cardholder.city,
              @"name": cardholder.name,
              @"postalCode": cardholder.postalCode,
              @"state": cardholder.state,
              @"country": cardholder.country
          },
          @"customer": @{
              @"firstName": customer.firstName,
              @"lastName": customer.lastName,
              @"address1": customer.address1,
              @"address2": customer.address2,
              @"city": customer.city,
              @"state": customer.state,
              @"postalCode": customer.postalCode,
              @"country": customer.country,
              @"email": customer.email,
              @"phoneNumber": customer.phoneNumber
          },
          @"orderId": orderId
        };
        [self sendEventWithName:@"checkoutSuccessful" body:body];
      }
    }];
}

RCT_EXPORT_METHOD(initialize:(NSString*) key environment:(NSString*)environment locale:(NSString*) locale) {
  [[QuadPay sharedInstance] initialize:key environment:environment locale:locale];
}

- (void)invalidate {
  @synchronized (self) {
    self.pendingResultAttempt = nil; // the JS side is gone; nothing left to settle
  }
  [super invalidate];
}

/// Settles the attempt at most once; stale or duplicate calls do nothing.
- (void)settleAttempt:(id)attempt resolver:(RCTPromiseResolveBlock)resolve result:(NSDictionary *)result {
  @synchronized (self) {
    if (self.pendingResultAttempt != attempt) { return; }
    self.pendingResultAttempt = nil;
  }
  resolve(result);
}

RCT_EXPORT_METHOD(startCheckoutWithResult:
                  (NSString*) amount
                  merchantReference:(NSString*) merchantReference
                  customerFirstName:(NSString*) customerFirstName
                  customerEmail:(NSString*) customerEmail
                  customerLastName:(NSString*) customerLastName
                  customerPhoneNumber:(NSString*) customerPhoneNumber
                  customerAddressLine1:(NSString*) customerAddressLine1
                  customerAddressLine2:(NSString*) customerAddressLine2
                  customerPostalCode:(NSString*) customerPostalCode
                  customerCity:(NSString*) customerCity
                  customerState:(NSString*) customerState
                  customerCountry:(NSString*) customerCountry
                  merchantFeeForPaymentPlan:(NSString*) merchantFeeForPaymentPlan
                  checkoutFlow:(NSString*) checkoutFlow
                  resolver:(RCTPromiseResolveBlock) resolve
                  rejecter:(RCTPromiseRejectBlock) reject
    ) {
    NSDecimalNumber *decimalAmount = amount.length > 0 ? [NSDecimalNumber decimalNumberWithString:amount locale:NULL] : nil;
    if (decimalAmount == nil || [decimalAmount isEqualToNumber:[NSDecimalNumber notANumber]]) {
      reject(@"INVALID_ARGUMENT", @"amount must be a numeric string", nil);
      return;
    }
    id attempt = [NSObject new];
    @synchronized (self) {
      if (self.pendingResultAttempt != nil) {
        reject(@"CHECKOUT_IN_PROGRESS", @"A checkout is already in progress", nil);
        return;
      }
      self.pendingResultAttempt = attempt;
    }

    dispatch_async(dispatch_get_main_queue(), ^{
      QuadPayCheckoutDetails* details = [[QuadPayCheckoutDetails alloc] init];
      details.amount = decimalAmount;
      details.merchantReference = merchantReference;
      details.customerPhoneNumber = customerPhoneNumber;
      details.customerCity = customerCity;
      details.customerState = customerState;
      details.customerAddressLine1 = customerAddressLine1;
      details.customerAddressLine2 = customerAddressLine2;
      details.customerPostalCode = customerPostalCode;
      details.customerCountry = customerCountry;
      details.customerFirstName = customerFirstName;
      details.customerLastName = customerLastName;
      details.customerEmail = customerEmail;
      details.merchantFeeForPaymentPlan = merchantFeeForPaymentPlan;
      details.checkoutFlow = checkoutFlow;

      UIViewController *rootViewController = RCTPresentedViewController();
      if (rootViewController == nil) {
        [self settleAttempt:attempt resolver:resolve result:QPFailure(nil, nil, QuadPayCheckoutErrorCodeCheckoutFailed, nil)];
        return;
      }
      // The SDK dismisses the checkout itself, then calls this exactly once on the main thread.
      UIViewController *view = [QuadPayVirtualCheckoutViewController startCheckoutWithResult:details completion:^(QuadPayCheckoutResult *result) {
        [self settleAttempt:attempt resolver:resolve result:QPResultDict(result)];
      }];
      [rootViewController presentViewController:view animated:YES completion:nil];
    });
}

RCT_EXPORT_METHOD(startVirtualCheckout:
                  (NSString*) amount
                  merchantReference:(NSString*) merchantReference
                  customerFirstName:(NSString*) customerFirstName
                  customerEmail:(NSString*) customerEmail
                  customerLastName:(NSString*) customerLastName
                  customerPhoneNumber:(NSString*) customerPhoneNumber
                  customerAddressLine1:(NSString*) customerAddressLine1
                  customerAddressLine2:(NSString*) customerAddressLine2
                  customerPostalCode:(NSString*) customerPostalCode
                  customerCity:(NSString*) customerCity
                  customerState:(NSString*) customerState
                  customerCountry:(NSString*) customerCountry
                  merchantFeeForPaymentPlan:(NSString*) merchantFeeForPaymentPlan
                  checkoutFlow:(NSString*) checkoutFlow
    ) {
    dispatch_async(dispatch_get_main_queue(), ^{
      QuadPayCheckoutDetails* details = [QuadPayCheckoutDetails alloc];
        details.amount = [NSDecimalNumber decimalNumberWithString:amount locale:NULL];
        details.merchantReference = merchantReference;
        details.customerPhoneNumber = customerPhoneNumber;
        details.customerCity = customerCity;
        details.customerState = customerState;
        details.customerAddressLine1 = customerAddressLine1;
        details.customerAddressLine2 = customerAddressLine2;
        details.customerPostalCode = customerPostalCode;
        details.customerCountry = customerCountry;
        details.customerFirstName = customerFirstName;
        details.customerLastName = customerLastName;
        details.customerEmail = customerEmail;
        details.merchantFeeForPaymentPlan = merchantFeeForPaymentPlan;
        details.checkoutFlow = checkoutFlow;

      QuadPayVirtualCheckoutViewController* view = [QuadPayVirtualCheckoutViewController startCheckout:self details:details];
          UIViewController *rootViewController = RCTPresentedViewController();
      
          [rootViewController presentViewController:view animated:YES completion:nil];
    });
}

RCT_EXPORT_METHOD(startCheckout:
                  (NSString*) amount
                  merchantReference:(NSString*) merchantReference
                  customerFirstName:(NSString*) customerFirstName
                  customerEmail:(NSString*) customerEmail
                  customerLastName:(NSString*) customerLastName
                  customerPhoneNumber:(NSString*) customerPhoneNumber
                  customerAddressLine1:(NSString*) customerAddressLine1
                  customerAddressLine2:(NSString*) customerAddressLine2
                  customerPostalCode:(NSString*) customerPostalCode
                  customerCity:(NSString*) customerCity
                  customerState:(NSString*) customerState
                  customerCountry:(NSString*) customerCountry
                  merchantFeeForPaymentPlan:(NSString*) merchantFeeForPaymentPlan
                  checkoutFlow:(NSString*) checkoutFlow
    ) {
    dispatch_async(dispatch_get_main_queue(), ^{
      QuadPayCheckoutDetails* details = [QuadPayCheckoutDetails alloc];
          details.amount = [NSDecimalNumber decimalNumberWithString:amount locale:NULL];
          details.merchantReference = merchantReference;
          details.customerPhoneNumber = customerPhoneNumber;
          details.customerCity = customerCity;
          details.customerState = customerState;
          details.customerAddressLine1 = customerAddressLine1;
          details.customerAddressLine2 = customerAddressLine2;
          details.customerPostalCode = customerPostalCode;
          details.customerCountry = customerCountry;
          details.customerFirstName = customerFirstName;
          details.customerLastName = customerLastName;
          details.customerEmail = customerEmail;
          details.merchantFeeForPaymentPlan = merchantFeeForPaymentPlan;
          details.checkoutFlow = checkoutFlow;

      QuadPayCheckoutViewController* view = [QuadPayCheckoutViewController startCheckout:self details:details];
          UIViewController *rootViewController = RCTPresentedViewController();
      
          [rootViewController presentViewController:view animated:YES completion:nil];
    });
}

@end
