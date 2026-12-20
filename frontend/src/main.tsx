import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";

import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { Provider } from "react-redux";
import { api } from "../convex/_generated/api";
import { convex } from "./convex/client";
import setupStore from "./store";

import './i18n';

ReactDOM.createRoot(document.getElementById("root")!).render(
  <Provider store={setupStore()}>
    <React.StrictMode>
      {convex ? (
        <ConvexAuthProvider client={convex} api={api.auth}>
          <App />
        </ConvexAuthProvider>
      ) : (
        <App />
      )}
    </React.StrictMode>
  </Provider>
);
