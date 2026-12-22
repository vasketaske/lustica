import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import i18n from '../i18n';
import '../index.css';
import './routemap.css';
import RouteMap from './RouteMap';

const setTitle = () => { document.title = i18n.t('rm.title'); };
setTitle();
i18n.on('languageChanged', setTitle);

createRoot(document.getElementById('root')!).render(<StrictMode><RouteMap /></StrictMode>);
