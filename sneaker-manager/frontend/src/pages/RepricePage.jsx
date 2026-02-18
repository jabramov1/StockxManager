import { useState, useEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { DollarSign, RefreshCw, TrendingDown } from 'lucide-react';
import { productsApi, repriceApi } from '../api';

function ProductRow({ product, highlighted }) {
  const rowRef = useRef(null);

  useEffect(() => {
    if (highlighted && rowRef.current) {
      rowRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlighted]);
  const [editPrices, setEditPrices] = useState({});
  const [marketData, setMarketData] = useState(null);
  const [loadingMarket, setLoadingMarket] = useState(false);
  const queryClient = useQueryClient();

  const stockxListing = product.listings?.find(l => l.platform === 'stockx' && l.status === 'active');
  const ebayListing = product.listings?.find(l => l.platform === 'ebay' && l.status === 'active');

  const applyMutation = useMutation({
    mutationFn: (prices) => repriceApi.apply({ productId: product.id, prices }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['products'] });
      setEditPrices({});
    },
  });

  const autoMutation = useMutation({
    mutationFn: () => repriceApi.auto({ productId: product.id, belowLowestAskBy: 1 }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products'] }),
  });

  async function fetchMarket() {
    setLoadingMarket(true);
    try {
      const res = await repriceApi.getMarketData(product.id);
      setMarketData(res.data.marketData);
    } catch (e) {
      alert(`Failed to fetch market data: ${e.response?.data?.error || e.message}`);
    } finally {
      setLoadingMarket(false);
    }
  }

  function handlePriceChange(platform, val) {
    setEditPrices(prev => ({ ...prev, [platform]: parseFloat(val) || '' }));
  }

  function handleApply() {
    const prices = {};
    if (editPrices.stockx && stockxListing) prices.stockx = editPrices.stockx;
    if (editPrices.ebay && ebayListing) prices.ebay = editPrices.ebay;
    if (Object.keys(prices).length === 0) return;
    applyMutation.mutate(prices);
  }

  return (
    <tr
      id={`product-${product.id}`}
      ref={rowRef}
      className={`hover:bg-gray-50 transition-colors ${highlighted ? 'bg-blue-50 ring-2 ring-inset ring-blue-300' : ''}`}
    >
      <td className="px-4 py-3 text-sm">
        <div>
          <span className="font-medium">{product.name}</span>
          <span className="text-gray-400 ml-2 text-xs">{product.sku}</span>
        </div>
      </td>
      <td className="px-4 py-3 text-sm text-gray-600">{product.size}</td>

      <td className="px-4 py-3 text-sm text-center">
        {stockxListing ? (
          <input
            type="number"
            step="1"
            min="1"
            className="w-20 text-center border rounded px-1 py-0.5 text-sm"
            defaultValue={stockxListing.ask_price}
            onChange={e => handlePriceChange('stockx', e.target.value)}
          />
        ) : '-'}
      </td>

      <td className="px-4 py-3 text-sm text-center">
        {ebayListing ? (
          <input
            type="number"
            step="0.01"
            min="0.01"
            className="w-20 text-center border rounded px-1 py-0.5 text-sm"
            defaultValue={ebayListing.ask_price}
            onChange={e => handlePriceChange('ebay', e.target.value)}
          />
        ) : '-'}
      </td>

      <td className="px-4 py-3 text-sm text-center">
        {marketData ? (
          <div className="space-y-0.5">
            {marketData.stockx?.lowestAsk != null && (
              <div className="text-green-700 font-medium">
                ${marketData.stockx.lowestAsk} <span className="text-xs text-gray-400">SX</span>
              </div>
            )}
            {marketData.ebay?.lowestAsk != null && (
              <div className="text-blue-700 font-medium">
                ${marketData.ebay.lowestAsk} <span className="text-xs text-gray-400">eBay</span>
              </div>
            )}
            {!marketData.stockx?.lowestAsk && !marketData.ebay?.lowestAsk && (
              <span className="text-gray-400 text-xs">N/A</span>
            )}
          </div>
        ) : (
          <button
            onClick={fetchMarket}
            disabled={loadingMarket}
            className="text-xs text-blue-600 hover:text-blue-800 disabled:opacity-50"
          >
            {loadingMarket ? 'Loading...' : 'Fetch'}
          </button>
        )}
      </td>

      <td className="px-4 py-3 text-right space-x-2">
        <button
          onClick={handleApply}
          disabled={applyMutation.isPending || Object.keys(editPrices).length === 0}
          className="text-xs px-2 py-1 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50"
        >
          <DollarSign className="w-3 h-3 inline" /> Apply
        </button>
        <button
          onClick={() => autoMutation.mutate()}
          disabled={autoMutation.isPending}
          className="text-xs px-2 py-1 bg-green-600 text-white rounded hover:bg-green-700 disabled:opacity-50"
        >
          <TrendingDown className="w-3 h-3 inline" /> Beat $1
        </button>
      </td>
    </tr>
  );
}

export default function RepricePage() {
  const queryClient = useQueryClient();
  const { hash } = useLocation();
  const highlightedId = hash ? parseInt(hash.replace('#product-', '')) : null;

  const { data, isLoading } = useQuery({
    queryKey: ['products', 1],
    queryFn: () => productsApi.getAll(1, 100).then(r => r.data),
  });

  const activeProducts = (data?.data || []).filter(
    p => p.listings?.some(l => l.status === 'active')
  );

  const beatAllMutation = useMutation({
    mutationFn: async () => {
      await Promise.allSettled(
        activeProducts.map(p => repriceApi.auto({ productId: p.id, belowLowestAskBy: 1 }))
      );
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['products'] }),
  });

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-gray-900">Repricing</h1>
        <button
          onClick={() => beatAllMutation.mutate()}
          disabled={beatAllMutation.isPending || activeProducts.length === 0}
          className="flex items-center gap-2 px-4 py-2 text-sm bg-blue-600 text-white rounded-md hover:bg-blue-700 disabled:opacity-50"
        >
          <RefreshCw className="w-4 h-4" />
          {beatAllMutation.isPending ? 'Repricing...' : 'Beat All by $1'}
        </button>
      </div>

      {isLoading ? (
        <div className="text-center py-12 text-gray-500">Loading...</div>
      ) : activeProducts.length === 0 ? (
        <div className="text-center py-12 text-gray-500">
          No active listings to reprice. Add products and list them first.
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow-sm border border-gray-200 overflow-hidden">
          <table className="min-w-full divide-y divide-gray-200">
            <thead className="bg-gray-50">
              <tr>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Product</th>
                <th className="px-4 py-3 text-left text-xs font-medium text-gray-500 uppercase">Size</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">StockX Ask</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">eBay Ask</th>
                <th className="px-4 py-3 text-center text-xs font-medium text-gray-500 uppercase">Market Low</th>
                <th className="px-4 py-3 text-right text-xs font-medium text-gray-500 uppercase">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {activeProducts.map(product => (
                <ProductRow key={product.id} product={product} highlighted={product.id === highlightedId} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
