import { useAction, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useDispatch } from "react-redux";
import { api } from "../../convex/_generated/api";
import {
  useCreateOrderMutation,
  useCreatePaymentIntentMutation,
  useGetStripePublicKeyQuery,
  useGetTotalMutation,
} from "../store/apis/orderApi";
import { useCart } from "../store/hooks/cartHooks";
import { useOrder } from "../store/hooks/orderHooks";
import type { CartItem } from "../store/interfaces/cartInterfaces";
import type { DeliveryPickupInterface, Prices } from "../store/interfaces/orderInterfaces";
import { setPrices } from "../store/slices/orderSlice";
import { convex } from "./client";
import { useErrorText } from "./request";

export interface Shortage {
  id: number;
  name: string;
  french_name: string;
  left: number;
}

interface Quote {
  prices: Prices;
  shortages: Shortage[];
  isLoading: boolean;
}

// What the cart costs with the chosen option, worked out by the server.
const useDjangoQuote = (cartItems: CartItem[], option: DeliveryPickupInterface): Quote => {
  const dispatch = useDispatch();
  const { prices } = useOrder();
  const [getTotal, { isLoading }] = useGetTotalMutation();
  useEffect(() => {
    const items = cartItems.map(({ id, qty }) => ({ id, qty }));
    getTotal({ items, option })
      .unwrap()
      .then((fetched) => dispatch(setPrices(fetched)))
      .catch((error) => console.error("Failed to fetch prices:", error));
  }, [option, cartItems, getTotal, dispatch]);
  return { prices, shortages: [], isLoading };
};

const convexItems = (cartItems: CartItem[]) =>
  cartItems.map(({ id, qty }) => ({ productLegacyId: id, quantity: qty }));

const useConvexQuote = (cartItems: CartItem[], option: DeliveryPickupInterface): Quote => {
  const quote = useQuery(api.checkout.quote, { items: convexItems(cartItems), option });
  return useMemo(
    () => ({
      prices: {
        subtotal: quote && quote.subtotalCents / 100,
        tax: quote && quote.taxCents / 100,
        shipping: quote && quote.shippingCents / 100,
        total: quote && quote.totalCents / 100,
      },
      shortages: (quote?.shortages ?? []).map((short) => {
        const inCart = cartItems.find((item) => item.id === short.productLegacyId);
        return {
          id: short.productLegacyId,
          name: short.name || inCart?.name || "",
          french_name: short.frenchName || inCart?.french_name || "",
          left: short.left,
        };
      }),
      isLoading: quote === undefined,
    }),
    [quote, cartItems],
  );
};

export const useQuote: (cartItems: CartItem[], option: DeliveryPickupInterface) => Quote = convex
  ? useConvexQuote
  : useDjangoQuote;

// What the payment form needs. `orderId` is the order the payment is for, once there is one.
export interface PaymentSetup {
  stripeKey?: string;
  clientSecret?: string;
  orderId?: number;
  error?: string;
}

// Django charges what the page says, then saves the order once the card goes through.
const useDjangoPaymentSetup = (amount: number | undefined): PaymentSetup => {
  const { data: key } = useGetStripePublicKeyQuery();
  const [createPaymentIntent] = useCreatePaymentIntentMutation();
  const [clientSecret, setClientSecret] = useState<string>();
  useEffect(() => {
    if (amount === undefined) return;
    createPaymentIntent({ amount })
      .unwrap()
      .then((intent) => setClientSecret(intent.client_secret))
      .catch((error) => console.error("Failed to start the payment:", error));
  }, [amount, createPaymentIntent]);
  return { stripeKey: key?.stripe_public, clientSecret };
};

// Convex saves the order first, holding its stock, and charges that order's own total.
// Each change to the cart or the option starts a new one, which cancels the last.
const useConvexPaymentSetup = (): PaymentSetup => {
  const { i18n } = useTranslation();
  const errorText = useErrorText();
  const { cartItems, shippingAddress } = useCart();
  const { option } = useOrder();
  const stripeKey = useQuery(api.checkout.stripeKey);
  const start = useAction(api.payments.start);
  const [setup, setSetup] = useState<PaymentSetup>({});
  const started = useRef<string>(null);

  const args = useMemo(
    () => ({
      items: convexItems(cartItems),
      option,
      address: shippingAddress?.address ? shippingAddress : undefined,
      locale: i18n.language === "fr" ? ("fr" as const) : ("en" as const),
    }),
    [cartItems, option, shippingAddress, i18n.language],
  );

  useEffect(() => {
    // React runs an effect twice while developing. One order per cart is enough.
    const key = JSON.stringify(args);
    if (started.current === key) return;
    started.current = key;
    setSetup({});
    start(args)
      .then(({ clientSecret, legacyId }) => {
        if (started.current === key) setSetup({ clientSecret, orderId: legacyId });
      })
      .catch((cause) => {
        const code = cause instanceof ConvexError && typeof cause.data === "string" ? cause.data : "OTHER_ERROR";
        if (code === "OTHER_ERROR") console.error(cause);
        if (started.current === key) setSetup({ error: errorText({ error: code }) });
      });
  }, [args, start, errorText]);

  return { ...setup, stripeKey: stripeKey ?? undefined };
};

export const usePaymentSetup: (amount: number | undefined) => PaymentSetup = convex
  ? useConvexPaymentSetup
  : useDjangoPaymentSetup;

// Called once Stripe has taken the payment. Returns the number of the order to open.
type FinishOrder = (orderId?: number) => Promise<number>;

const useDjangoFinishOrder = (): FinishOrder => {
  const { cartItems, shippingAddress } = useCart();
  const order = useOrder();
  const [createOrder] = useCreateOrderMutation();
  return async () => (await createOrder({ order, orderItems: cartItems, shippingAddress }).unwrap()).id;
};

// The order exists already. Stripe's webhook marks it paid, and its page updates when it does.
const useConvexFinishOrder = (): FinishOrder => async (orderId) => orderId!;

export const useFinishOrder: () => FinishOrder = convex ? useConvexFinishOrder : useDjangoFinishOrder;
