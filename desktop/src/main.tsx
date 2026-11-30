import React from 'react';
import ReactDOM from 'react-dom/client';
import { WorkstationApp } from './WorkstationApp';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <WorkstationApp />
  </React.StrictMode>,
);
