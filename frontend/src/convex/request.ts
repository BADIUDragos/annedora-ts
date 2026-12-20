import type { SerializedError } from "@reduxjs/toolkit";
import type { FetchBaseQueryError } from "@reduxjs/toolkit/query";
import { ConvexError } from "convex/values";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

export interface RequestState {
  isLoading: boolean;
  isSuccess: boolean;
  error?: FetchBaseQueryError | SerializedError;
}

// The same pair RTK Query gives a page: a function to call, and how the call is going.
export type Request<Args> = readonly [(args: Args) => unknown, RequestState];

// What Convex Auth answers when it refuses. Some carry a detail, such as `minimumLength`.
export interface UserError {
  error: string;
  retryAfterMs?: number;
  cause?: unknown;
}

// Says why a call was refused, in the visitor's language. The codes are in locales/*/errors.json.
export const useErrorText = () => {
  const { t } = useTranslation("errors");
  return useCallback(
    (userError: UserError): string =>
      t([userError.error, "OTHER_ERROR"], {
        ...userError,
        minutes: Math.ceil((userError.retryAfterMs ?? 0) / 60_000),
      }),
    [t],
  );
};

// `send` returns the reason it was refused, or null. It may also throw a ConvexError with a code.
export const useConvexRequest = <Args>(
  send: (args: Args) => Promise<UserError | null>,
): Request<Args> => {
  const errorText = useErrorText();
  const [state, setState] = useState<RequestState>({ isLoading: false, isSuccess: false });

  const trigger = async (args: Args) => {
    setState({ isLoading: true, isSuccess: false });
    let refused: UserError | null;
    try {
      refused = await send(args);
    } catch (cause) {
      const known = cause instanceof ConvexError && typeof cause.data === "string";
      refused = { error: known ? cause.data : "OTHER_ERROR", cause };
    }
    if (refused?.error === "OTHER_ERROR") console.error(refused.cause);
    setState({
      isLoading: false,
      isSuccess: !refused,
      error: refused ? { message: errorText(refused) } : undefined,
    });
  };
  return [trigger, state];
};
