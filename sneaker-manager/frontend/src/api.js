import axios from 'axios';

const api = axios.create({
  baseURL: 'http://localhost:3001',
  headers: { 'Content-Type': 'application/json' },
});

// Auto-attach JWT token
api.interceptors.request.use(config => {
  const token = localStorage.getItem('jwt');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

// Handle 401 -> redirect to login
api.interceptors.response.use(
  res => res,
  err => {
    if (err.response?.status === 401) {
      localStorage.removeItem('jwt');
      window.location.href = '/login';
    }
    return Promise.reject(err);
  }
);

export const authApi = {
  login: (password) => api.post('/auth/login', { password }),
  refresh: () => api.post('/auth/refresh'),
  status: () => api.get('/auth/status'),
  stockxConnect: () => api.get('/auth/stockx/connect'),
  ebayConnect: () => api.get('/auth/ebay/connect'),
};

export const productsApi = {
  getAll: (page = 1, limit = 50) => api.get(`/products?page=${page}&limit=${limit}`),
  getById: (id) => api.get(`/products/${id}`),
  create: (data) => api.post('/products', data),
  update: (id, data) => api.put(`/products/${id}`, data),
  delete: (id) => api.delete(`/products/${id}`),
};

export const repriceApi = {
  getMarketData: (productId) => api.get(`/reprice/market-data/${productId}`),
  getMarketPrice: (sku, size) => api.get(`/reprice/market-price?sku=${encodeURIComponent(sku)}&size=${encodeURIComponent(size)}`),
  apply: (data) => api.post('/reprice/apply', data),
  auto: (data) => api.post('/reprice/auto', data),
};

export const syncApi = {
  run: () => api.post('/sync/run'),
  getLogs: (page = 1, limit = 50) => api.get(`/sync/logs?page=${page}&limit=${limit}`),
  getStatus: () => api.get('/sync/status'),
  getPending: () => api.get('/sync/pending'),
  deletePending: (id) => api.delete(`/sync/pending/${id}`),
};

export const platformsApi = {
  getStatus: () => api.get('/platforms'),
  test: (platform) => api.post(`/platforms/${platform}/test`),
  disconnect: (platform) => api.post(`/platforms/${platform}/disconnect`),
};

export default api;
