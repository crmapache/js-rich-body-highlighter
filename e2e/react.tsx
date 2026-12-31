import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { MuscleMap } from 'js-rich-body-highlighter/react';
import { controls, initial, options } from './fixture';

function App() {
  const [selection, setSelection] = useState(initial);
  useEffect(() => controls(setSelection), []);
  return <MuscleMap {...options} {...selection} />;
}

createRoot(document.getElementById('app')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
