import { Suspense, lazy } from 'react';
import { Navigate } from 'react-router-dom';
import Layout from '../layout';
import Setup from '../pages/Setup';

const Accounts = lazy(() => import('../pages/Accounts'));
const Analytics = lazy(() => import('../pages/Analytics'));
const Assistant = lazy(() => import('../pages/Assistant'));
const BillDesign = lazy(() => import('../pages/BillDesign'));
const Dashboard = lazy(() => import('../pages/Dashboard'));
const Files = lazy(() => import('../pages/Files'));
const Form = lazy(() => import('../pages/Form'));
const Help = lazy(() => import('../pages/Help'));
const History = lazy(() => import('../pages/History'));
const Parties = lazy(() => import('../pages/Parties'));
const PartyStatement = lazy(() => import('../pages/PartyStatement'));
const Products = lazy(() => import('../pages/Products'));
const Settings = lazy(() => import('../pages/Settings'));
const User = lazy(() => import('../pages/User'));

export const routes = [
  { path: '/', element: <Setup /> },
  {
    element: (
      <Suspense fallback={null}>
        <Layout />
      </Suspense>
    ),
    children: [
      { path: 'dashboard', element: <Dashboard /> },
      { path: 'form', element: <Form /> },
      { path: 'form/:id', element: <Form /> },
      { path: 'history', element: <History /> },
      { path: 'parties', element: <Parties /> },
      { path: 'parties/:id', element: <PartyStatement /> },
      { path: 'products', element: <Products /> },
      { path: 'analytics', element: <Analytics /> },
      { path: 'accounts', element: <Accounts /> },
      { path: 'assistant', element: <Assistant /> },
      { path: 'bill-design', element: <BillDesign /> },
      { path: 'user', element: <User /> },
      { path: 'files', element: <Files /> },
      { path: 'settings', element: <Settings /> },
      { path: 'help', element: <Help /> },
      { path: '*', element: <Navigate to="/dashboard" replace /> },
    ],
  },
];
