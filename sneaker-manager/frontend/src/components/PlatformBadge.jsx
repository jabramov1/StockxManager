export default function PlatformBadge({ platform, connected, status }) {
  const colors = {
    active: 'bg-green-100 text-green-800',
    sold: 'bg-blue-100 text-blue-800',
    delisted: 'bg-gray-100 text-gray-600',
    error: 'bg-red-100 text-red-800',
    pending: 'bg-yellow-100 text-yellow-800',
  };

  const dotColor = connected ? 'bg-green-400' : 'bg-red-400';
  const badgeColor = colors[status] || 'bg-gray-100 text-gray-600';

  const platformLabels = {
    stockx: 'StockX',
    ebay: 'eBay',
    goat: 'GOAT',
  };

  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${badgeColor}`}>
      <span className={`w-2 h-2 rounded-full mr-1.5 ${dotColor}`}></span>
      {platformLabels[platform] || platform}
      {status && ` - ${status}`}
    </span>
  );
}
