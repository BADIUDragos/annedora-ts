import { Container} from "react-bootstrap";
import ProductForm from "../components/ProductForm";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useSaveProduct } from "../../../../convex/admin";
import { ProductState } from "../../../../store/interfaces/productInterfaces";

export const AdminCreateProductPage: React.FC = () => {
  const [saveProduct, { isLoading, isSuccess, error }] = useSaveProduct();
  const [productData, setProductData] = useState<Partial<ProductState>>({
    id: 0,
    name: "",
    french_name: "",
    image: "",
    category: "honey",
    description: "",
    french_description: "",
    rating: 0,
    price: 0,
    count_in_stock: 0,
    collects_tax: false,
  });
  
  const [image, setImage] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    if (isSuccess) {
      navigate("/admin/products");
    }
  }, [isSuccess, navigate]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setProductData((prevState) => ({
      ...prevState,
      [name]:
        name === "price" || name === "count_in_stock" // Changed countInStock to count_in_stock
          ? parseFloat(value)
          : name === "collects_tax"
          ? e.target.checked // Use checked for checkbox boolean value
          : value,
    }));
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files) {
      const file = e.target.files[0];
      setImage(file);
      setImagePreview(URL.createObjectURL(file));
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    await saveProduct({ product: productData, image });
  };

  return (
    <Container>
      <h1>Create Product</h1>
      <ProductForm
        productData={productData}
        imagePreview={imagePreview}
        isLoading={isLoading}
        error={error}
        handleInputChange={handleInputChange}
        handleFileChange={handleFileChange}
        handleSubmit={handleSubmit}
        isUpdate={false}
      />
    </Container>
  );
};