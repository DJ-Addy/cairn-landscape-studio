import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { UiLab } from './UiLab';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <UiLab />
  </StrictMode>,
);
