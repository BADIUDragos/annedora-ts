import React, { useState } from "react";
import { PaymentElement, AddressElement } from "@stripe/react-stripe-js";
import { Form, Button, Alert } from "react-bootstrap";
import { useStripe, useElements } from "@stripe/react-stripe-js";
import { useNavigate } from "react-router-dom";
import { useFinishOrder } from "../../../convex/checkout";
import { useDispatch } from "react-redux";
import { resetOrder } from "../../../store/slices/orderSlice";
import { clearCart } from "../../../store/slices/cartSlice";
import { useTranslation } from "react-i18next";

const CheckoutForm: React.FC<{ orderId?: number }> = ({ orderId: startedOrder }) => {
  const { t } = useTranslation("order");

  const stripe = useStripe();
  const elements = useElements();
  const navigate = useNavigate();
  const finishOrder = useFinishOrder();

  const [message, setMessage] = useState<string | null | undefined>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);

  const dispatch = useDispatch();

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!stripe || !elements) {
      return;
    }

    setIsProcessing(true);

    const { error } = await stripe.confirmPayment({
      elements,
      confirmParams: {},
      redirect: "if_required",
    });

    if (error) {
      setMessage(error.message);
      setIsProcessing(false);
      return;
    }

    let orderId: number;
    try {
      orderId = await finishOrder(startedOrder);
    } catch (error: any) {
      setMessage(error.data ? error.data.message : error.message);
      setIsProcessing(false);
      return;
    }

    try {
      // Leave first: PlaceOrderScreen sends an empty cart to the home page.
      await navigate(`/orders/${orderId}`, { flushSync: true });
    } finally {
      // The order is paid, so never leave it in the cart to be paid again.
      dispatch(clearCart());
      dispatch(resetOrder());
    }
  };

  return (
    <Form id="payment-form" onSubmit={handleSubmit}>
      <AddressElement
        options={{
          mode: "shipping",
          fields: {
            phone: "always",
          },
        }}
      />
      <PaymentElement id="payment-element" />
      <Button
        disabled={isProcessing || !stripe || !elements}
        id="submit"
        className="mt-3 w-100"
        type="submit"
      >
        {isProcessing ? t("processing") : t("payNow")}
      </Button>
      {message && (
        <Alert className="mt-3" variant="info">
          {message}
        </Alert>
      )}
    </Form>
  );
};

export default CheckoutForm;
