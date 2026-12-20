import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App.tsx";

import { ConvexProvider } from "convex/react";
import { Provider } from "react-redux";
import { convex } from "./convex/client";
import setupStore from "./store";

import './i18n';

ReactDOM.createRoot(document.getElementById("root")!).render(
  <Provider store={setupStore()}>
    <React.StrictMode>
      {convex ? (
        <ConvexProvider client={convex}>
          <App />
        </ConvexProvider>
      ) : (
        <App />
      )}
    </React.StrictMode>
  </Provider>
);
