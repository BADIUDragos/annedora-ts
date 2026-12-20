import { useMutation, useQuery } from "convex/react";
import { useMemo } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import {
  useDeleteUserMutation,
  useGetUserByIdQuery,
  useListUsersQuery,
  useUpdateUserMutation,
  type PaginatedUsers,
  type UserListArgs,
} from "../store/apis/usersApi";
import type { UserInfoState } from "../store/interfaces/authInterfaces";
import { convex } from "./client";
import { useConvexRequest, type Request, type RequestState } from "./request";

type Result<Data> = Pick<RequestState, "isLoading" | "error"> & { data?: Data; isFetching?: boolean };

// A Convex id is text. The pages only pass it along, in links and back to these hooks.
type Account = NonNullable<ReturnType<typeof useQuery<typeof api.users.get>>>;
const toUserInfo = (user: Account): UserInfoState => ({
  id: user.id as unknown as number,
  first_name: user.name,
  email: user.email,
  isStaff: user.isStaff,
  isSuperuser: false,
  permissions: [],
  created_at: new Date(user.createdAt).toISOString(),
});

// Convex sends every account; the page's sorting and pages happen here, as Django does them.
const useConvexUserList = ({ page, pageSize, sort, direction }: UserListArgs): Result<PaginatedUsers> => {
  const users = useQuery(api.users.list);
  const data = useMemo(() => {
    if (!users) return undefined;
    const key = (user: Account) =>
      sort === "first_name"
        ? user.name.toLowerCase()
        : sort === "email"
          ? user.email.toLowerCase()
          : sort === "is_staff"
            ? Number(user.isStaff)
            : user.createdAt;
    const sorted = [...users].sort((a, b) => {
      const order = key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0;
      return direction === "asc" ? order : -order;
    });
    const start = (page - 1) * pageSize;
    return {
      count: users.length,
      page,
      page_size: pageSize,
      results: sorted.slice(start, start + pageSize).map(toUserInfo),
    };
  }, [users, page, pageSize, sort, direction]);
  return { data, isLoading: users === undefined, isFetching: false };
};
export const useUserList: (args: UserListArgs) => Result<PaginatedUsers> = convex
  ? useConvexUserList
  : useListUsersQuery;

const useDjangoUser = (id: string): Result<UserInfoState> => useGetUserByIdQuery(Number(id));
const useConvexUser = (id: string): Result<UserInfoState> => {
  const user = useQuery(api.users.get, { id });
  const data = useMemo(() => (user ? toUserInfo(user) : undefined), [user]);
  return {
    data,
    isLoading: user === undefined,
    error: user === null ? { message: "This account doesn't exist." } : undefined,
  };
};
export const useUser: (id: string) => Result<UserInfoState> = convex ? useConvexUser : useDjangoUser;

export interface UserUpdate {
  id: string;
  name: string;
  email: string;
  isStaff: boolean;
}

const useDjangoUpdateUser = (): Request<UserUpdate> => {
  const [update, state] = useUpdateUserMutation();
  const send = ({ id, name, email, isStaff }: UserUpdate) =>
    update({ id: Number(id), data: { first_name: name, email, isStaff } });
  return [send, state];
};

// Convex Auth can't change an address yet, so the email field stays as it is.
const useConvexUpdateUser = (): Request<UserUpdate> => {
  const update = useMutation(api.users.update);
  return useConvexRequest(async ({ id, name, isStaff }: UserUpdate) => {
    await update({ id: id as Id<"users">, name, isStaff });
    return null;
  });
};
export const useUpdateUser: () => Request<UserUpdate> = convex ? useConvexUpdateUser : useDjangoUpdateUser;
export const canChangeEmail = !convex;

const useConvexDeleteUser = (): Request<number> => {
  const remove = useMutation(api.users.remove);
  return useConvexRequest(async (id: number) => {
    await remove({ id: id as unknown as Id<"users"> });
    return null;
  });
};
export const useDeleteUser: () => Request<number> = convex ? useConvexDeleteUser : useDeleteUserMutation;
