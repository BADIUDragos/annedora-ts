import { useConvexAuth, useQuery } from "convex/react";
import { useMemo } from "react";
import { useSelector } from "react-redux";
import { api } from "../../convex/_generated/api";
import type { RootState } from "../store";
import type { UserInfoState } from "../store/interfaces/authInterfaces";
import { convex } from "./client";

export type SessionUser = Omit<UserInfoState, "id">;

interface Session {
  userInfo: SessionUser | null;
  // True until a saved Convex session has been checked. Django's is read from storage at once.
  isLoading: boolean;
}

const useDjangoSession = (): Session => {
  const userInfo = useSelector((state: RootState) => state.auth.userInfo);
  return { userInfo, isLoading: false };
};

const useConvexSession = (): Session => {
  const { isLoading, isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const userInfo = useMemo(
    () =>
      me
        ? {
            first_name: me.name || (me.email ?? ""),
            email: me.email ?? "",
            isStaff: me.isStaff,
            isSuperuser: false,
            permissions: [],
          }
        : null,
    [me],
  );
  return { userInfo, isLoading: isLoading || (isAuthenticated && me === undefined) };
};

// Who is signed in, for every page.
export const useAuth: () => Session = convex ? useConvexSession : useDjangoSession;
