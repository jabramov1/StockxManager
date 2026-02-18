import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { productsApi } from '../api';

export default function EditProductPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [error, setError] = useState('');

  const [form, setForm] = useState(null);

  const { data: product, isLoading } = useQuery({
    queryKey: ['product', id],
    queryFn: () => productsApi.getById(id).then(r => r.data),
  });

  // Populate form once product loads
  useEffect(() => {
    if (product) {
      setForm({
        sku: product.sku || '',
        name: product.name || '',
        brand: product.brand || '',
        colorway: product.colorway || '',
        size: product.size || '',
        size_type: product.size_type || 'US',
        condition: product.condition || 'new_no_defects',
        quantity: product.quantity ?? 1,
        cost_price: product.cost_price ?? '',
        notes: product.notes || '',
      });
    }
  }, [product]);

  const mutation = useMutation({
    mutationFn: (data) => productsApi.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries(['products']);
      queryClient.invalidateQueries(['product', id]);
      navigate('/inventory');
    },
    onError: (err) => {
      setError(err.response?.data?.error || err.response?.data?.details?.[0]?.message || 'Failed to update product');
    },
  });

  const handleSubmit = (e) => {
    e.preventDefault();
    setError('');

    const data = {};
    if (form.name) data.name = form.name;
    if (form.brand !== undefined) data.brand = form.brand || null;
    if (form.colorway !== undefined) data.colorway = form.colorway || null;
    if (form.size) data.size = form.size;
    if (form.size_type) data.size_type = form.size_type;
    if (form.condition) data.condition = form.condition;
    data.quantity = parseInt(form.quantity) || 1;
    data.cost_price = form.cost_price !== '' ? parseFloat(form.cost_price) : null;
    if (form.notes !== undefined) data.notes = form.notes || null;

    mutation.mutate(data);
  };

  const updateField = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  if (isLoading || !form) {
    return <div className="text-center py-12 text-gray-500">Loading...</div>;
  }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Edit Product</h1>

      <form onSubmit={handleSubmit} className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 space-y-4">
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">SKU</label>
            <input
              type="text"
              value={form.sku}
              disabled
              className="w-full border rounded-md px-3 py-2 text-sm bg-gray-50 text-gray-500 cursor-not-allowed"
              title="SKU cannot be changed after creation"
            />
            <p className="text-xs text-gray-400 mt-1">SKU cannot be changed</p>
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Name *</label>
            <input
              type="text"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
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
            <label className="block text-sm font-medium text-gray-700 mb-1">Size *</label>
            <input
              type="text"
              value={form.size}
              onChange={(e) => updateField('size', e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm"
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

        <div className="bg-blue-50 border border-blue-200 rounded-md p-3">
          <p className="text-xs text-blue-700">
            To change prices on StockX or eBay, use the <a href="/reprice" className="underline font-medium">Reprice page</a>.
          </p>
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
            {mutation.isPending ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    </div>
  );
}
