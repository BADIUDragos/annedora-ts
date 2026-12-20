import { Alert } from "react-bootstrap";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import FormContainer from "../../components/FormContainer";
import Loader from "../../components/Loader";
import { useValidateEmail } from "../../convex/account";

// Convex only: the page the emailed registration link opens.
const ValidateEmailPage: React.FC = () => {
  const { t } = useTranslation("register");
  const [params] = useSearchParams();
  const { isLoading, error } = useValidateEmail(params.get("code") ?? "");

  return (
    <FormContainer xs={12} md={6} className="justify-content-md-center">
      <h1>{t("confirmEmail")}</h1>
      {isLoading ? (
        <Loader />
      ) : error ? (
        <Alert variant="danger">
          {error} <Link to="/register">{t("tryAgain")}</Link>
        </Alert>
      ) : (
        <Alert variant="success">
          {t("emailConfirmed")} <Link to="/products">{t("browseProducts")}</Link>
        </Alert>
      )}
    </FormContainer>
  );
};

export default ValidateEmailPage;
