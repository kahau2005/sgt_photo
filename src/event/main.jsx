/* Trang album /su-kien/:id → su-kien.html */
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles/brand.css";
import "../styles/motion.css";
import EventPage from "./EventPage.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <EventPage />
  </StrictMode>,
);
