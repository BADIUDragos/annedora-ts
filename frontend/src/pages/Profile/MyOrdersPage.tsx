import { Alert, Container } from "react-bootstrap";
import Loader from "../../components/Loader";
import { useMyOrders } from "../../convex/orders";
import getErrorString from "../../store/errorHandling/getErrorString";
import OrderTable from "../../components/OrderTable";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";

const MyOrdersPage: React.FC = () => {
  const { data: orders, error, isLoading } = useMyOrders();

  const { t } = useTranslation("order");

  return (
    <Container>
        <h2>{t("myOrders")}</h2>
        {isLoading ? (
          <Loader />
        ) : error ? (
          <Alert variant="danger">{getErrorString(error)}</Alert>
        ) : orders && orders.length > 0 ? (
          <OrderTable filteredOrders={orders} />
        ) : (
          <Alert variant="info">
            {t("noOrders")}{" "}
            <Link to="/products">{t("browseOurProducts")}</Link>
          </Alert>
        )}
    </Container>
  );
};

export default MyOrdersPage;
