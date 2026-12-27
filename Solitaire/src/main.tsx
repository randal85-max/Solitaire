import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
createRoot(document.getElementById('root')!).render(<App />);

// When started by the desktop launcher, hold a connection open so it can exit when the window closes.
if ((window as unknown as { __LAUNCHER__?: boolean }).__LAUNCHER__) new EventSource('/live');
