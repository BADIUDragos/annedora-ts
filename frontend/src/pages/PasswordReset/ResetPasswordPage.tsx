import { useState } from "react";
import FormContainer from "../../components/FormContainer";
import { Form, Alert, Button } from "react-bootstrap";
import Loader from "../../components/Loader";
import { useResetPassword } from "../../convex/account";
import { convex } from "../../convex/client";
import getErrorString from "../../store/errorHandling/getErrorString";
import { useTranslation } from "react-i18next";

const ResetPasswordPage = () => {
  const { t } = useTranslation("register");

  const [email, setEmail] = useState("");

  const [resetPasswordRequest, { isSuccess, error, isLoading }] =
    useResetPassword();

  const submitHandler = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    try {
      await resetPasswordRequest({ email: email });
    } catch (error: any) {
      console.error("Failed to reset password:", getErrorString(error));
    }
  };

  return (
    <FormContainer xs={12} md={6} className="justify-content-md-center">
      <h1>{t("resetPassword")}</h1>

      {!isSuccess && (
        <Form onSubmit={submitHandler}>
          <Form.Group controlId="email">
            <Form.Label>{t("enterEmail")}</Form.Label>
            <Form.Control
              required
              type="email"
              placeholder={t("enterEmail")}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Form.Group>

          <Button type="submit" variant="primary" className="w-100 mt-3 mb-3">
          {t("resetPassword")}
          </Button>
        </Form>
      )}

      {error && <Alert variant="danger">{getErrorString(error)}</Alert>}
      {isSuccess && (
        <Alert variant="success">
          {t("checkYourEmail")} {convex && `${t("sameBrowser")} ${t("tenMinutes")}`}
        </Alert>
      )}
      {isLoading && <Loader />}
    </FormContainer>
  );
};

export default ResetPasswordPage;
