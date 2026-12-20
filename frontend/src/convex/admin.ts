import { useAction, useMutation, useQuery } from "convex/react";
import { ConvexError } from "convex/values";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import {
  useGetAllOrdersQuery,
  useMarkOrderAsDeliveredMutation,
  useMarkOrderAsShippedMutation,
} from "../store/apis/orderApi";
import {
  useCreateProductMutation,
  useDeleteProductMutation,
  useUpdateProductMutation,
} from "../store/apis/productApi";
import type { ProductState } from "../store/interfaces/productInterfaces";
import { convex } from "./client";
import type { OrderRow } from "./orders";
import { useConvexRequest, type Request, type RequestState } from "./request";

type Result<Data> = Pick<RequestState, "isLoading" | "error"> & { data?: Data };

// Products. `id` is missing for a new product; `image` is a new photo, if one was chosen.
export interface ProductSave {
  id?: number;
  product: Partial<ProductState>;
  image: File | null;
}

const useDjangoSaveProduct = (): Request<ProductSave> => {
  const [create, created] = useCreateProductMutation();
  const [update, updated] = useUpdateProductMutation();
  const save = ({ id, product, image }: ProductSave) => {
    const formData = new FormData();
    Object.entries(product).forEach(([key, value]) => {
      if (key !== "image" && value !== undefined && value !== null) formData.append(key, value.toString());
    });
    if (image) formData.append("image", image);
    return id === undefined ? create(formData) : update({ id, formData });
  };
  return [save, created.isUninitialized ? updated : created];
};

// Sends the photo straight to Cloudinary with a signature from Convex, and returns its address.
const useUploadPhoto = () => {
  const sign = useAction(api.photos.uploadSignature);
  return async (image: File): Promise<string> => {
    const { url, fields } = await sign();
    const body = new FormData();
    Object.entries(fields).forEach(([key, value]) => body.append(key, value));
    body.append("file", image);
    const response = await fetch(url, { method: "POST", body });
    const uploaded = (await response.json()) as { secure_url?: string };
    if (!response.ok || !uploaded.secure_url) {
      console.error("Cloudinary refused the photo:", uploaded);
      throw new ConvexError("PHOTO_UPLOAD_FAILED");
    }
    return uploaded.secure_url;
  };
};

const useConvexSaveProduct = (): Request<ProductSave> => {
  const create = useMutation(api.products.create);
  const update = useMutation(api.products.update);
  const upload = useUploadPhoto();
  return useConvexRequest(async ({ id, product, image }: ProductSave) => {
    const fields = {
      name: product.name ?? "",
      frenchName: product.french_name ?? "",
      imageUrl: image ? await upload(image) : (product.image ?? ""),
      // The server refuses a category it doesn't know.
      category: (product.category ?? "honey") as Doc<"products">["category"],
      description: product.description ?? "",
      frenchDescription: product.french_description ?? "",
      // Not rounded: the server refuses a fraction of a cent rather than change the price.
      priceCents: Number((Number(product.price ?? 0) * 100).toFixed(6)),
      countInStock: Number(product.count_in_stock ?? 0),
      collectsTax: product.collects_tax ?? false,
    };
    if (id === undefined) await create(fields);
    else await update({ legacyId: id, ...fields });
    return null;
  });
};

export const useSaveProduct: () => Request<ProductSave> = convex ? useConvexSaveProduct : useDjangoSaveProduct;

const useConvexDeleteProduct = (): Request<number> => {
  const remove = useMutation(api.products.remove);
  return useConvexRequest(async (legacyId: number) => {
    await remove({ legacyId });
    return null;
  });
};
export const useDeleteProduct: () => Request<number> = convex ? useConvexDeleteProduct : useDeleteProductMutation;

// Orders.
const useConvexAllOrders = (): Result<OrderRow[]> => {
  const orders = useQuery(api.orders.all);
  const data = useMemo(
    () =>
      orders?.map((order) => ({
        id: order.legacyId,
        user: { first_name: order.customerName },
        paid_at: order.paidAt === undefined ? undefined : new Date(order.paidAt).toISOString(),
        total_price: order.totalCents / 100,
        is_shipped: order.shippedAt !== undefined,
        is_delivered: order.deliveredAt !== undefined,
      })),
    [orders],
  );
  return { data, isLoading: orders === undefined };
};
export const useAllOrders: () => Result<OrderRow[]> = convex ? useConvexAllOrders : useGetAllOrdersQuery;

const useConvexMarkShipped = (): Request<number> => {
  const mark = useMutation(api.orders.markShipped);
  return useConvexRequest(async (legacyId: number) => {
    await mark({ legacyId });
    return null;
  });
};
export const useMarkShipped: () => Request<number> = convex ? useConvexMarkShipped : useMarkOrderAsShippedMutation;

const useConvexMarkDelivered = (): Request<number> => {
  const mark = useMutation(api.orders.markDelivered);
  return useConvexRequest(async (legacyId: number) => {
    await mark({ legacyId });
    return null;
  });
};
export const useMarkDelivered: () => Request<number> = convex
  ? useConvexMarkDelivered
  : useMarkOrderAsDeliveredMutation;
