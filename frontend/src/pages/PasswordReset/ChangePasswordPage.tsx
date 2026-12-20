import { useState } from "react";
import { useLocation } from "react-router-dom";
import FormContainer from "../../components/FormContainer";
import { Alert, Button, Form } from "react-bootstrap";
import Loader from "../../components/Loader";
import { useNewPassword } from "../../convex/account";
import getErrorString from "../../store/errorHandling/getErrorString";
import { useTranslation } from "react-i18next";

const ChangePasswordScreen = () => {

  const { t } = useTranslation("register")

  const location = useLocation();
  const searchParams = new URLSearchParams(location.search);
  const { link, save, saving } = useNewPassword(searchParams);
  const error = link.error ?? saving.error;

  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const [message, setMessage] = useState("");

  const submitHandler = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setMessage("Passwords do not match.");
    } else {
      setMessage("");
      await save(password);
    }
  };

  return (
    <FormContainer xs={12} md={6} className="justify-content-md-center">
      <h1>{t("changePassword")}</h1>

      {link.isLoading && <Loader />}

      {!saving.isLoading && !saving.isSuccess && !link.error && !link.isLoading && (
        <Form onSubmit={submitHandler}>
          <Form.Group controlId="password">
            <Form.Label>{t("newPassword")}:</Form.Label>
            <Form.Control
              required
              type="password"
              placeholder={t("enterPassword")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            ></Form.Control>
          </Form.Group>

          <Form.Group controlId="confirm-password" className="mt-3">
            <Form.Label>{t("confirmPassword")}:</Form.Label>
            <Form.Control
              required
              type="password"
              placeholder={t("confirmPassword")}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            ></Form.Control>
          </Form.Group>

          <Button
            type="submit"
            variant="primary"
            className="btn-block w-100 mt-3 mb-3"
          >
            {t("changePassword")}
          </Button>

          {message && <Alert variant="danger">{message}</Alert>}

        </Form>
      )}

      {error && <Alert variant="danger">{getErrorString(error)}</Alert>}
      {saving.isSuccess && (
        <Alert variant="success">{t("changeSuccess")}</Alert>
      )}
      {saving.isLoading && <Loader />}
    </FormContainer>
  );
};

export default ChangePasswordScreen;
