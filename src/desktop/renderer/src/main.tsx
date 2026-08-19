import React from 'react';
import ReactDOM from 'react-dom/client';
import { Refine } from '@refinedev/core';
import App from './App';
import { customAuthProvider } from './providers/auth-provider';
import { customDataProvider } from './providers/data-provider';
import { accessControlProvider } from './providers/access-control-provider';
import './index.css';

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Refine
      dataProvider={customDataProvider}
      authProvider={customAuthProvider}
      accessControlProvider={accessControlProvider}
      resources={[
        { name: 'profiles' },
        { name: 'proxies' },
        { name: 'groups' },
        { name: 'audit-logs' },
        { name: 'users' },
      ]}
      options={{ syncWithLocation: false, warnWhenUnsavedChanges: false }}
    >
      <App />
    </Refine>
  </React.StrictMode>
);
