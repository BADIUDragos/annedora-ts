import { IdleJs } from "idle-js";

import { useLogout } from "../convex/account";
import { useAuth } from "../store";
import { useEffect } from "react";

export const useIdle = (milliseconds: number = 900000): void => {
  const logout = useLogout();
  const { userInfo } = useAuth();
  const signedIn = userInfo !== null;

  useEffect(() => {
    if (signedIn) {
      const idle = new IdleJs({
        idle: milliseconds,
        onIdle: () => {
          logout();
        },
        events: ["mousemove", "keydown", "mousedown"],
      });

      idle.start();

      return () => {
        idle.stop();
      };
    }
  }, [logout, signedIn, milliseconds]);
};
