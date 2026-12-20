import React from "react";
import { Card, Row, Col, Container } from "react-bootstrap";
import { Link } from "react-router-dom";
import "./ProductCategories.css";
import { useTranslation } from "react-i18next";

const ProductCategories: React.FC = () => {
  const { t } = useTranslation("home");

  const categories = [
    {
      name: t("honey"),
      link: "/products?category=honey",
      image: "/images/honeyCategory.webp",
    },
    {
      name: t("candles"),
      link: "/products?category=candles",
      image: "/images/candlesCategory.webp",
    },
    {
      name: t("soaps"),
      link: "/products?category=soaps",
      image: "/images/soapsCategory.webp",
    },
    {
      name: t("other"),
      link: "/products?category=other",
      image: "/images/specialCategory.webp",
    },
    {
      name: t("materials"),
      link: "/products?category=materials",
      image: "/images/materialsCategory.webp",
    },
    {
      name: t("events"),
      link: "/products?category=events",
      image: "/images/eventsCategory.webp",
    },
  ];

  return (
    <Container fluid>
      <h1 className="mx-1 my-5">{t("categoriesTitle")}</h1>
      <Row className="mt-3">
        {categories.map((category) => (
          <Col key={category.name} md={6} className="mb-4">
            <Link to={category.link} style={{ textDecoration: "none" }}>
              <Card className="category-card">
                <Card.Img variant="bottom" src={category.image} />
                <div className="category-name">{category.name}</div>
              </Card>
            </Link>
          </Col>
        ))}
      </Row>
    </Container>
  );
};

export default ProductCategories;
