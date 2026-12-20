import { useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import { useGetMyOrdersQuery, useGetOrderByIdQuery } from "../store/apis/orderApi";
import type { CreatedOrder } from "../store/interfaces/orderInterfaces";
import { convex } from "./client";
import { useErrorText, type RequestState } from "./request";

type Result<Data> = Pick<RequestState, "isLoading" | "error"> & { data?: Data };

// The parts of an order that a list shows.
export type OrderRow = Pick<CreatedOrder, "id" | "total_price" | "is_shipped" | "is_delivered"> & {
  user: { first_name: string };
  paid_at?: string;
};

const iso = (time: number) => new Date(time).toISOString();

type ConvexOrder = NonNullable<FunctionReturnType<typeof api.orders.byLegacyId>>;

// The shape the order page already uses.
export const toCreatedOrder = (order: ConvexOrder): CreatedOrder => ({
  id: order.legacyId,
  user: {
    id: 0,
    first_name: order.customer.name,
    email: order.customer.email,
    permissions: [],
    isSuperuser: false,
    isStaff: false,
  },
  subtotal: order.subtotalCents / 100,
  tax_price: order.taxCents / 100,
  shipping_price: order.shippingCents / 100,
  total_price: order.totalCents / 100,
  is_paid: order.paidAt !== undefined,
  paid_at: order.paidAt === undefined ? "" : iso(order.paidAt),
  is_shipped: order.shippedAt !== undefined,
  shipped_date: order.shippedAt === undefined ? null : iso(order.shippedAt),
  is_delivered: order.deliveredAt !== undefined,
  delivered_at: order.deliveredAt === undefined ? null : iso(order.deliveredAt),
  order_option: order.option,
  shipping_address: order.address ?? { address: "", city: "", postalCode: "" },
  order_items: order.items.map((item, index) => ({
    id: index,
    order: order.legacyId,
    product: item.productLegacyId ?? 0,
    name: item.name,
    french_name: item.name,
    image: item.imageUrl,
    qty: item.quantity,
    // As text, like Django sends it, to keep both decimals on the page.
    price: (item.priceCents / 100).toFixed(2) as unknown as number,
  })),
});

const useConvexMyOrders = (): Result<OrderRow[]> => {
  const orders = useQuery(api.orders.mine);
  const data = useMemo(
    () =>
      orders?.map((order) => ({
        id: order.legacyId,
        user: { first_name: order.customerName },
        paid_at: order.paidAt === undefined ? undefined : iso(order.paidAt),
        total_price: order.totalCents / 100,
        is_shipped: order.shippedAt !== undefined,
        is_delivered: order.deliveredAt !== undefined,
      })),
    [orders],
  );
  return { data, isLoading: orders === undefined };
};
export const useMyOrders: () => Result<OrderRow[]> = convex ? useConvexMyOrders : useGetMyOrdersQuery;

const useConvexOrderById = (legacyId: number): Result<CreatedOrder> => {
  const errorText = useErrorText();
  const order = useQuery(api.orders.byLegacyId, { legacyId });
  const data = useMemo(() => (order ? toCreatedOrder(order) : undefined), [order]);
  return {
    data,
    isLoading: order === undefined,
    error: order === null ? { message: errorText({ error: "ORDER_NOT_FOUND" }) } : undefined,
  };
};
export const useOrderById: (id: number) => Result<CreatedOrder> = convex
  ? useConvexOrderById
  : useGetOrderByIdQuery;
