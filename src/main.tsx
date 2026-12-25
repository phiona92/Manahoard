import '@fontsource-variable/instrument-sans';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { startNavigation } from './store.ts';
import { App } from './ui/App.tsx';

startNavigation();
createRoot(document.getElementById('root')!).render(<App />);
