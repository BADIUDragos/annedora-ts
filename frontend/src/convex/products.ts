import { useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { useGetProductByIdQuery, useListProductsQuery } from "../store/apis/productApi";
import type { ProductState } from "../store/interfaces/productInterfaces";
import { convex } from "./client";

// The shape the pages already use. Django sends a price as text ("15.00"), which is what keeps the
// two decimals on the page, although ProductState calls it a number.
export const toProductState = (product: Doc<"products">): ProductState => ({
  id: product.legacyId,
  name: product.name,
  french_name: product.frenchName,
  image: product.imageUrl,
  category: product.category,
  description: product.description,
  french_description: product.frenchDescription,
  rating: product.rating,
  price: (product.priceCents / 100).toFixed(2) as unknown as number,
  count_in_stock: product.countInStock,
  num_reviews: product.numReviews,
  reviews: [],
  collects_tax: product.collectsTax,
});

interface Result<Data> {
  data?: Data;
  isLoading: boolean;
}

const useConvexProducts = (): Result<ProductState[]> => {
  const products = useQuery(api.products.list);
  const data = useMemo(() => products?.map(toProductState), [products]);
  return { data, isLoading: products === undefined };
};

const useConvexProduct = (legacyId: number): Result<ProductState> => {
  const product = useQuery(api.products.byLegacyId, { legacyId });
  const data = useMemo(() => (product ? toProductState(product) : undefined), [product]);
  return { data, isLoading: product === undefined };
};

// Chosen once, when the app loads, so a page always calls the same hooks.
export const useProducts: () => Result<ProductState[]> = convex
  ? useConvexProducts
  : useListProductsQuery;
export const useProduct: (id: number) => Result<ProductState> = convex
  ? useConvexProduct
  : useGetProductByIdQuery;
