import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { productsApi, repriceApi } from '../api';

export default function AddProductPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');
  const [stockxMarket, setStockxMarket] = useState(null); // { lowestAsk, loading, error }
  const fetchTimerRef = useRef(null);

  const [form, setForm] = useState({
    sku: '',
    name: '',
    brand: '',
    colorway: '',
    size: '',
    size_type: 'US',
    condition: 'new_no_defects',
    quantity: 1,
    cost_price: '',
    notes: '',
    platforms: {
      stockx: { enabled: false, ask_price: '' },
      ebay: { enabled: false, ask_price: '' },
    },
  });

  const mutation = useMutation({
    mutationFn: (data) => productsApi.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries(['products']);
      navigate('/inventory');
    },
    onError: (err) => {
      setError(err.response?.data?.error || err.response?.data?.details?.[0]?.message || 'Failed to create product');
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');

    const data = {
      sku: form.sku,
      name: form.name,
      brand: form.brand || undefined,
      colorway: form.colorway || undefined,
      size: form.size,
      size_type: form.size_type,
      condition: form.condition,
      quantity: parseInt(form.quantity) || 1,
      cost_price: form.cost_price ? parseFloat(form.cost_price) : undefined,
      notes: form.notes || undefined,
    };

    // Add platform configs
    const platforms = {};
    for (const [platform, config] of Object.entries(form.platforms)) {
      if (config.enabled && config.ask_price) {
        platforms[platform] = { enabled: true, ask_price: parseFloat(config.ask_price) };
      }
    }
    if (Object.keys(platforms).length > 0) {
      data.platforms = platforms;
    }

    mutation.mutate(data);
  };

  const updateField = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  // Compute missing fields synchronously from current values (drives red glow live)
  function getMissingFields(sku, size) {
    const missing = [];
    if (!sku) missing.push('sku');
    if (!size) missing.push('size');
    return missing;
  }

  async function doFetchMarketPrice(sku, size) {
    setStockxMarket(prev => ({ ...prev, loading: true, lowestAsk: null, error: null }));
    try {
      const res = await repriceApi.getMarketPrice(sku, size);
      setStockxMarket({ loading: false, lowestAsk: res.data.lowestAsk, missingFields: [], error: null });
    } catch (e) {
      const raw = e.response?.data?.error || '';
      const msg = raw.toLowerCase().includes('not connected')
        ? 'StockX not connected — go to Settings to link your account'
        : raw || 'Could not fetch market price';
      setStockxMarket({ loading: false, lowestAsk: null, missingFields: [], error: msg });
    }
  }

  // Live effect: whenever StockX enabled + sku/size change, update red glow immediately
  // and debounce the actual API fetch (600ms after user stops typing)
  useEffect(() => {
    if (!form.platforms.stockx.enabled) {
      setStockxMarket(null);
      return;
    }

    const missing = getMissingFields(form.sku, form.size);

    if (missing.length > 0) {
      // Immediately show which fields are missing — no fetch needed
      setStockxMarket({ loading: false, lowestAsk: null, missingFields: missing, error: null });
      return;
    }

    // Both fields are filled — debounce the fetch
    if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    fetchTimerRef.current = setTimeout(() => {
      doFetchMarketPrice(form.sku, form.size);
    }, 600);

    return () => {
      if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    };
  }, [form.sku, form.size, form.platforms.stockx.enabled]);

  function handleStockxToggle(enabled) {
    updatePlatform('stockx', 'enabled', enabled);
    // The useEffect above will handle the rest
  }

  function retryFetchMarketPrice() {
    doFetchMarketPrice(form.sku, form.size);
  }

  const updatePlatform = (platform, field, value) => setForm(prev => ({
    ...prev,
    platforms: {
      ...prev.platforms,
      [platform]: { ...prev.platforms[platform], [field]: value },
    },
  }));

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Add New Product</h1>

      <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={`block text-sm font-medium mb-1 ${stockxMarket?.missingFields?.includes('sku') ? 'text-red-500' : 'text-gray-700'}`}>SKU *</label>
            <input
              type="text"
              value={form.sku}
              onChange={(e) => updateField('sku', e.target.value)}
              className={`w-full border rounded-md px-3 py-2 text-sm transition-colors ${
                stockxMarket?.missingFields?.includes('sku')
                  ? 'border-red-400 ring-2 ring-red-200 animate-pulse'
                  : ''
              }`}
              placeholder="DD1391-100"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Name *</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
              placeholder="Air Jordan 1 Retro High OG Chicago"
              required
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Brand</label>
            <input
              type="text"
              value={form.brand}
              onChange={(e) => updateField('brand', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
              placeholder="Nike"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Colorway</label>
            <input
              type="text"
              value={form.colorway}
              onChange={(e) => updateField('colorway', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
              placeholder="White/Black/Red"
            />
          </div>
        </div>

        <div className="grid grid-cols-4 gap-4">
          <div>
            <label className={`block text-sm font-medium mb-1 ${stockxMarket?.missingFields?.includes('size') ? 'text-red-500' : 'text-gray-700'}`}>Size *</label>
            <input
              type="text"
              value={form.size}
              onChange={(e) => updateField('size', e.target.value)}
              className={`w-full border rounded-md px-3 py-2 text-sm transition-colors ${
                stockxMarket?.missingFields?.includes('size')
                  ? 'border-red-400 ring-2 ring-red-200 animate-pulse'
                  : ''
              }`}
              placeholder="10.5"
              required
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Size Type</label>
            <select
              value={form.size_type}
              onChange={(e) => updateField('size_type', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
            >
              <option value="US">US</option>
              <option value="EU">EU</option>
              <option value="UK">UK</option>
              <option value="CM">CM</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Qty</label>
            <input
              type="number"
              value={form.quantity}
              onChange={(e) => updateField('quantity', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
              min="1"
              step="1"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Condition</label>
            <select
              value={form.condition}
              onChange={(e) => updateField('condition', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
            >
              <option value="new_no_defects">New (No Defects)</option>
              <option value="new_with_defects">New (With Defects)</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Cost Price ($)</label>
          <input
            type="number"
            value={form.cost_price}
            onChange={(e) => updateField('cost_price', e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm"
            placeholder="200"
            min="0"
            step="0.01"
          />
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Notes</label>
          <textarea
            value={form.notes}
            onChange={(e) => updateField('notes', e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm"
            rows={2}
            placeholder="Optional notes..."
          />
        </div>

        {/* Platform Listing */}
        <div className="border-t pt-4">
          <h3 className="text-sm font-medium text-gray-700 mb-3">List on Platforms</h3>
          <div className="space-y-3">
            {/* StockX row */}
            <div className="flex items-start space-x-3">
              <label className="flex items-center space-x-2 pt-1.5">
                <input
                  type="checkbox"
                  checked={form.platforms.stockx.enabled}
                  onChange={(e) => handleStockxToggle(e.target.checked)}
                  className="rounded"
                />
                <span className="text-sm font-medium w-16">StockX</span>
              </label>
              {form.platforms.stockx.enabled && (
                <div className="flex flex-col gap-1">
                  <input
                    type="number"
                    value={form.platforms.stockx.ask_price}
                    onChange={(e) => updatePlatform('stockx', 'ask_price', e.target.value)}
                    className="border rounded-md px-3 py-1.5 text-sm w-32"
                    placeholder="Ask price"
                    min="1"
                    step="1"
                  />
                  {stockxMarket?.loading && (
                    <span className="text-xs text-gray-400">Fetching market price...</span>
                  )}
                  {!stockxMarket?.loading && stockxMarket?.lowestAsk != null && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-green-700 font-medium">
                        Market low: ${stockxMarket.lowestAsk}
                      </span>
                      <button
                        type="button"
                        onClick={() => updatePlatform('stockx', 'ask_price', stockxMarket.lowestAsk)}
                        className="text-xs text-blue-600 hover:text-blue-800 underline"
                      >
                        Use this
                      </button>
                      <button
                        type="button"
                        onClick={retryFetchMarketPrice}
                        className="text-xs text-gray-400 hover:text-gray-600 underline"
                      >
                        Refresh
                      </button>
                    </div>
                  )}
                  {!stockxMarket?.loading && stockxMarket?.missingFields?.length > 0 && (
                    <span className="text-xs text-red-500">
                      Fill in {stockxMarket.missingFields.join(' and ')} above first
                    </span>
                  )}
                  {!stockxMarket?.loading && !stockxMarket?.missingFields?.length && stockxMarket?.error && (
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-red-500">{stockxMarket.error}</span>
                      <button
                        type="button"
                        onClick={retryFetchMarketPrice}
                        className="text-xs text-blue-600 hover:text-blue-800 underline"
                      >
                        Retry
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* eBay row */}
            <div className="flex items-center space-x-3">
              <label className="flex items-center space-x-2">
                <input
                  type="checkbox"
                  checked={form.platforms.ebay.enabled}
                  onChange={(e) => updatePlatform('ebay', 'enabled', e.target.checked)}
                  className="rounded"
                />
                <span className="text-sm font-medium w-16">eBay</span>
              </label>
              {form.platforms.ebay.enabled && (
                <input
                  type="number"
                  value={form.platforms.ebay.ask_price}
                  onChange={(e) => updatePlatform('ebay', 'ask_price', e.target.value)}
                  className="border rounded-md px-3 py-1.5 text-sm w-32"
                  placeholder="Ask price"
                  min="1"
                  step="1"
                />
              )}
            </div>
          </div>
        </div>

        {error && <p className="text-red-500 text-sm">{error}</p>}

        <div className="flex justify-end space-x-3 pt-2">
          <button
            type="button"
            onClick={() => navigate('/inventory')}
            className="px-4 py-2 text-sm text-gray-700 bg-gray-100 rounded-md hover:bg-gray-200"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={mutation.isPending}
            className="px-4 py-2 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50"
          >
            {mutation.isPending ? 'Creating...' : 'Add Product'}
          </button>
        </div>
      </form>
    </div>
  );
}
