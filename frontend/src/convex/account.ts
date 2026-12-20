import {
  useCompletePasswordRecovery,
  useCompleteSignUpWithEmailPassword,
  useSignInWithEmailPassword,
  useSignUpWithEmailPassword,
  useStartPasswordRecovery,
} from "@convex-dev/auth/methods/email-password/react";
import { useAuthActions } from "@convex-dev/auth/react";
import { useMutation } from "convex/react";
import { useCallback, useEffect } from "react";
import { useSelector } from "react-redux";
import { api } from "../../convex/_generated/api";
import { isValidName } from "../../convex/model/names";
import type { RootState } from "../store";
import {
  useLoginMutation,
  useLogoutMutation,
  useRegisterMutation,
  useResetPasswordMutation,
  useUpdatePasswordMutation,
  useValidateTokenQuery,
} from "../store/apis/authApi";
import type {
  EmailInterface,
  LoginCredentials,
  RegisterCredentials,
} from "../store/interfaces/authInterfaces";
import { convex } from "./client";
import { useConvexRequest, useErrorText, type Request, type RequestState } from "./request";

// --- Sign in and out

const useConvexLogin = (): Request<LoginCredentials> => {
  const { signIn } = useSignInWithEmailPassword(api.auth);
  return useConvexRequest(async ({ username, password }) => {
    const result = await signIn({ email: username, password });
    return result.status === "error" ? result.userError : null;
  });
};
export const useLogin: () => Request<LoginCredentials> = convex ? useConvexLogin : useLoginMutation;

const useDjangoLogout = () => {
  const refresh = useSelector((state: RootState) => state.auth.tokens?.refresh);
  const [logout] = useLogoutMutation();
  return useCallback(() => {
    if (refresh) logout({ refresh });
  }, [logout, refresh]);
};
const useConvexLogout = () => {
  const { signOut } = useAuthActions();
  return useCallback(() => void signOut(), [signOut]);
};
export const useLogout: () => () => void = convex ? useConvexLogout : useDjangoLogout;

// --- Register

// Convex Auth takes no name, so it waits here until the emailed link is opened. That link only
// works in the browser that registered, so the name is there when it is needed.
const pendingName = "annedora.pendingName";

const useConvexRegister = (): Request<RegisterCredentials> => {
  const { signUp } = useSignUpWithEmailPassword(api.auth);
  return useConvexRequest(async ({ username, email, password }) => {
    if (!isValidName(username)) return { error: "INVALID_NAME" };
    const result = await signUp({ email, password });
    if (!result.success) return result.userError;
    localStorage.setItem(pendingName, username);
    return null;
  });
};
export const useRegister: () => Request<RegisterCredentials> = convex
  ? useConvexRegister
  : useRegisterMutation;

// Convex only. Finishes a registration as soon as the emailed link opens, and signs the person in.
export const useValidateEmail = (emailCode: string) => {
  const errorText = useErrorText();
  const state = useCompleteSignUpWithEmailPassword(api.auth, { emailCode });
  const setName = useMutation(api.users.setName);
  const complete = state.status === "complete";
  useEffect(() => {
    const name = localStorage.getItem(pendingName);
    if (!complete || !name) return;
    localStorage.removeItem(pendingName);
    setName({ name }).catch(console.error);
  }, [complete, setName]);
  return {
    isLoading: state.status === "loading",
    error: state.status === "error" ? errorText(state.userError) : undefined,
  };
};

// --- Forgotten password

const useConvexResetPassword = (): Request<EmailInterface> => {
  const { startPasswordRecovery } = useStartPasswordRecovery(api.auth);
  return useConvexRequest(async ({ email }) => {
    const result = await startPasswordRecovery({ email });
    return result.success ? null : result.userError;
  });
};
export const useResetPassword: () => Request<EmailInterface> = convex
  ? useConvexResetPassword
  : useResetPasswordMutation;

// The page an emailed reset link opens: first whether the link is good, then saving the password.
interface NewPassword {
  link: Pick<RequestState, "isLoading" | "error">;
  save: (password: string) => unknown;
  saving: RequestState;
}

const useDjangoNewPassword = (params: URLSearchParams): NewPassword => {
  const uid = params.get("uid") ?? "";
  const token = params.get("token") ?? "";
  const { isLoading, error } = useValidateTokenQuery({ uid, token });
  const [updatePassword, saving] = useUpdatePasswordMutation();
  return {
    link: { isLoading, error },
    save: (password) => updatePassword({ password, uid, token }),
    saving,
  };
};

const useConvexNewPassword = (params: URLSearchParams): NewPassword => {
  const errorText = useErrorText();
  const state = useCompletePasswordRecovery(api.auth, { emailCode: params.get("code") ?? "" });
  const [save, saving] = useConvexRequest(async (newPassword: string) => {
    if (state.status !== "ready") return { error: "INVALID_CHALLENGE" };
    const result = await state.completePasswordRecovery({ newPassword });
    return result.status === "error" ? result.userError : null;
  });
  return {
    link: {
      isLoading: state.status === "loading",
      error: state.status === "error" ? { message: errorText(state.userError) } : undefined,
    },
    save,
    saving,
  };
};
export const useNewPassword: (params: URLSearchParams) => NewPassword = convex
  ? useConvexNewPassword
  : useDjangoNewPassword;
