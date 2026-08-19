import { DataProvider } from '@refinedev/core';
import { gatewayClient, GATEWAY_API_URL } from './gateway-client';

export const customDataProvider: DataProvider = {
  getList: async ({ resource }) => {
    const response = await gatewayClient.get(`/${resource}`);
    return {
      data: response.data.items || response.data,
      total: response.data.total || response.data.length || 0,
    };
  },

  getOne: async ({ resource, id }) => {
    const response = await gatewayClient.get(`/${resource}/${id}`);
    return {
      data: response.data,
    };
  },

  create: async ({ resource, variables }) => {
    const response = await gatewayClient.post(`/${resource}`, variables);
    return {
      data: response.data,
    };
  },

  update: async ({ resource, id, variables }) => {
    const response = await gatewayClient.put(`/${resource}/${id}`, variables);
    return {
      data: response.data,
    };
  },

  deleteOne: async ({ resource, id }) => {
    const response = await gatewayClient.delete(`/${resource}/${id}`);
    return {
      data: response.data,
    };
  },

  custom: async ({ url, method, filters, sorters, payload, query, headers }) => {
    const response = await gatewayClient.request({
      url,
      method,
      data: payload,
      params: { filters, sorters, ...query },
      headers,
    });
    return {
      data: response.data,
    };
  },

  getApiUrl: () => GATEWAY_API_URL,
};
