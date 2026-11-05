import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/brand.css';
import '../styles/motion.css';
import '../styles/filterStudio.css';
import FilterStudio from './FilterStudio.jsx';

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <FilterStudio />
  </StrictMode>,
);

