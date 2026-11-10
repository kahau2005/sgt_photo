import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles/brand.css";
import "../styles/motion.css";
import "../styles/booth.css";
import "../styles/reels.css";
import HomePage from "./HomePage.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <HomePage />
  </StrictMode>,
);
