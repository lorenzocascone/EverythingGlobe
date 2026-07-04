import { createRoot } from 'react-dom/client';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import './styles.css';
import { GlobeApp } from './globe/globeApp';
import { App } from './ui/App';

const globeContainer = document.getElementById('globe');
const uiContainer = document.getElementById('ui');
if (!globeContainer || !uiContainer) throw new Error('Missing #globe / #ui containers');

const globe = new GlobeApp(globeContainer);
createRoot(uiContainer).render(<App globe={globe} />);
