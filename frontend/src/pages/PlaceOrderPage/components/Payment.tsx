import { useMemo } from "react";
import { Alert } from "react-bootstrap";
import { Elements } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { useTranslation } from "react-i18next";
import Loader from "../../../components/Loader";
import { usePaymentSetup } from "../../../convex/checkout";
import CheckoutForm from "./CheckoutForm";

interface PaymentInterface {
  amount: number;
}

const Payment: React.FC<PaymentInterface> = ({ amount }) => {
  const { t } = useTranslation("order");
  const { stripeKey, clientSecret, orderId, error } = usePaymentSetup(amount);
  const stripePromise = useMemo(() => (stripeKey ? loadStripe(stripeKey) : null), [stripeKey]);

  return (
    <>
      <h2>{t("payment")}</h2>
      {error ? (
        <Alert variant="danger">{error}</Alert>
      ) : !stripePromise || !clientSecret ? (
        <Loader />
      ) : (
        // A new payment needs a new form: Stripe can't change the one it opened with.
        <Elements key={clientSecret} stripe={stripePromise} options={{ clientSecret }}>
          <CheckoutForm orderId={orderId} />
        </Elements>
      )}
    </>
  );
};

export default Payment;
