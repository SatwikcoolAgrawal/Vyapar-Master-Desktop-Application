import { Suspense, lazy } from 'react';
import { Navigate } from 'react-router-dom';
import Layout from '../layout';
import Setup from '../pages/Setup';

const About = lazy(() => import('../pages/About'));
const Analytics = lazy(() => import('../pages/Analytics'));
const Assistant = lazy(() => import('../pages/Assistant'));
const BillDesign = lazy(() => import('../pages/BillDesign'));
const Dashboard = lazy(() => import('../pages/Dashboard'));
const Form = lazy(() => import('../pages/Form'));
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
      { path: 'assistant', element: <Assistant /> },
      { path: 'bill-design', element: <BillDesign /> },
      { path: 'user', element: <User /> },
      { path: 'settings', element: <Settings /> },
      { path: 'about', element: <About /> },
      { path: '*', element: <Navigate to="/dashboard" replace /> },
    ],
  },
];
