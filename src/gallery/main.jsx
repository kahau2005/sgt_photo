/* Trang Gallery cá nhân & AI Model (/gallery → gallery.html) */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles/brand.css";
import "../styles/motion.css";
import "../styles/gallery.css";
import PersonalGallery from "./PersonalGallery.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <PersonalGallery />
  </StrictMode>,
);
