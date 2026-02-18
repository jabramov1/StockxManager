import { useState } from 'react';
import { X } from 'lucide-react';

export default function RepriceModal({ product, marketData, onApply, onClose }) {
  const [prices, setPrices] = useState({});

  const handleApply = () => {
    onApply?.(product.id, prices);
    onClose();
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-lg shadow-xl max-w-lg w-full mx-4 p-6">
        <div className="flex justify-between items-center mb-4">
          <h2 className="text-lg font-semibold">Reprice: {product.name}</h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <p className="text-sm text-gray-500 mb-4">SKU: {product.sku} | Size: {product.size}</p>

        <div className="space-y-4">
          {['stockx', 'ebay'].map(platform => {
            const data = marketData?.[platform];
            const platformLabel = platform === 'stockx' ? 'StockX' : 'eBay';

            return (
              <div key={platform} className="border rounded-lg p-3">
                <div className="flex justify-between items-center mb-2">
                  <span className="font-medium">{platformLabel}</span>
                  {data?.lowestAsk && (
                    <span className="text-sm text-gray-500">
                      Lowest ask: ${data.lowestAsk}
                    </span>
                  )}
                </div>
                <div className="flex items-center space-x-2">
                  <input
                    type="number"
                    placeholder="New price"
                    value={prices[platform] || ''}
                    onChange={(e) => setPrices(prev => ({ ...prev, [platform]: parseFloat(e.target.value) || '' }))}
                    className="flex-1 border rounded px-3 py-1.5 text-sm"
                    min="1"
                    step="1"
                  />
                  {data?.lowestAsk && (
                    <>
                      <button
                        onClick={() => setPrices(prev => ({ ...prev, [platform]: data.lowestAsk }))}
                        className="text-xs bg-gray-100 px-2 py-1 rounded hover:bg-gray-200"
                      >
                        Match
                      </button>
                      <button
                        onClick={() => setPrices(prev => ({ ...prev, [platform]: Math.max(data.lowestAsk - 1, 1) }))}
                        className="text-xs bg-blue-100 text-blue-700 px-2 py-1 rounded hover:bg-blue-200"
                      >
                        Beat $1
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        <div className="mt-6 flex justify-end space-x-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm text-gray-700 bg-gray-100 rounded-md hover:bg-gray-200"
          >
            Cancel
          </button>
          <button
            onClick={handleApply}
            className="px-4 py-2 text-sm text-white bg-blue-600 rounded-md hover:bg-blue-700"
            disabled={Object.keys(prices).length === 0}
          >
            Apply Prices
          </button>
        </div>
      </div>
    </div>
  );
}
