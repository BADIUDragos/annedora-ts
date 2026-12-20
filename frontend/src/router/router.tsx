import {
  HomePage,
  LoginPage,
  Layout,
  ErrorPage,
  NotFoundPage,
  RegisterPage,
  ResetPasswordPage,
  ChangePasswordPage,
  ValidateEmailPage,
} from "../pages";
import { createBrowserRouter } from "react-router-dom";
import { convex } from "../convex/client";
import adminRoutes from "./admin/routes";
import ordersRoutes from "./order/routes";
import productRoutes from "./products/routes";
import pollinationContactRoutes from "./pollination/routes";
import cartRoutes from "./cart/routes";
import placeOrderRoutes from "./placeOrder/routes";

// The pages that Convex Auth's emailed links open.
const convexRoutes = [
  { path: "/validate-email", element: <ValidateEmailPage /> },
  { path: "/reset-password", element: <ChangePasswordPage /> },
];

export const routes = [
  {
    element: <Layout />,
    children: [
      { path: "/", element: <HomePage /> },
      ...adminRoutes,
      ...ordersRoutes,
      ...productRoutes,
      ...pollinationContactRoutes,
      ...cartRoutes,
      ...placeOrderRoutes,
      { path: "/login", element: <LoginPage /> },
      {
        path: "/register",
        element: <RegisterPage />,
      },
      {
        path: "/resetpassword",
        element: <ResetPasswordPage />
      },
      {
        path: "/changepassword",
        element: <ChangePasswordPage />
      },
      ...(convex ? convexRoutes : []),
      { path: "*", element: <NotFoundPage /> },
    ],
    errorElement: <ErrorPage />,
  },
];

const router = createBrowserRouter(routes);

export default router;
