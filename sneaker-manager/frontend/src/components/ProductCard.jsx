import PlatformBadge from './PlatformBadge';

export default function ProductCard({ product, onEdit, onDelete }) {
  return (
    <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-4">
      <div className="flex justify-between items-start">
        <div>
          <h3 className="font-medium text-gray-900">{product.name}</h3>
          <p className="text-sm text-gray-500">SKU: {product.sku} | Size: {product.size}</p>
          {product.cost_price && (
            <p className="text-sm text-gray-400">Cost: ${product.cost_price.toFixed(2)}</p>
          )}
        </div>
        <div className="flex space-x-2">
          {product.listings?.map(listing => (
            <PlatformBadge
              key={listing.platform}
              platform={listing.platform}
              connected={true}
              status={listing.status}
            />
          ))}
        </div>
      </div>
      <div className="mt-3 flex justify-end space-x-2">
        <button
          onClick={() => onEdit?.(product)}
          className="text-sm text-blue-600 hover:text-blue-800"
        >
          Edit
        </button>
        <button
          onClick={() => onDelete?.(product)}
          className="text-sm text-red-600 hover:text-red-800"
        >
          Delete
        </button>
      </div>
    </div>
  );
}
