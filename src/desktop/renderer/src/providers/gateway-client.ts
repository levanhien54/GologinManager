import axios from 'axios';
import { attachAuthInterceptors } from './http-auth';

export const GATEWAY_API_URL = import.meta.env.VITE_API_GATEWAY_URL || 'http://localhost:4000/api/v1';

export const gatewayClient = axios.create({
  baseURL: GATEWAY_API_URL,
});

attachAuthInterceptors(gatewayClient);
