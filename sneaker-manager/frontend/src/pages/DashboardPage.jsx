import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Package, DollarSign, AlertCircle, TrendingUp, X, Trash2, BadgeDollarSign } from 'lucide-react';
import { productsApi, platformsApi, syncApi } from '../api';
import PlatformBadge from '../components/PlatformBadge';

export default function DashboardPage() {
  const [showPending, setShowPending] = useState(false);
  const queryClient = useQueryClient();

  const { data: productsData } = useQuery({
    queryKey: ['products', 1],
    queryFn: () => productsApi.getAll(1, 1000).then(r => r.data),
  });

  const { data: platforms } = useQuery({
    queryKey: ['platforms'],
    queryFn: () => platformsApi.getStatus().then(r => r.data),
  });

  const { data: syncStatus, refetch: refetchStatus } = useQuery({
    queryKey: ['syncStatus'],
    queryFn: () => syncApi.getStatus().then(r => r.data),
    refetchInterval: 30000,
  });

  const { data: logsData } = useQuery({
    queryKey: ['syncLogs'],
    queryFn: () => syncApi.getLogs(1, 10).then(r => r.data),
  });

  const { data: pendingData, isLoading: pendingLoading } = useQuery({
    queryKey: ['pendingActions'],
    queryFn: () => syncApi.getPending().then(r => r.data),
    enabled: showPending,
    refetchInterval: showPending ? 5000 : false,
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => syncApi.deletePending(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pendingActions'] });
      queryClient.invalidateQueries({ queryKey: ['syncStatus'] });
      refetchStatus();
    },
  });

  const products = productsData?.data || [];
  const totalProducts = productsData?.total || 0;
  const activeListings = products.reduce(
    (sum, p) => sum + (p.listings?.filter(l => l.status === 'active').length || 0), 0
  );
  const totalValue = products.reduce(
    (sum, p) => sum + (p.cost_price || 0), 0
  );
  const soldListings = products.flatMap(p =>
    (p.listings || [])
      .filter(l => l.status === 'sold' && l.sold_price != null)
      .map(l => ({ ...l, cost_price: p.cost_price, product_name: p.name }))
  );
  const recentSales = soldListings.slice(0, 5);
  const totalProfit = soldListings.reduce((sum, l) => {
    if (l.cost_price == null) return sum; // skip if no cost entered — don't inflate profit
    return sum + (l.sold_price - l.cost_price);
  }, 0);
  const recentErrors = (logsData?.data || []).filter(l => l.status === 'error');
  const pendingCount = syncStatus?.pendingRetries || 0;
  const pendingRows = pendingData?.data || [];

  return (
    <div>
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Dashboard</h1>

      {/* Stats */}
      <div className="grid grid-cols-1 md:grid-cols-5 gap-4 mb-8">
        <StatCard icon={Package} label="Total Products" value={totalProducts} />
        <StatCard icon={TrendingUp} label="Active Listings" value={activeListings} />
        <StatCard icon={DollarSign} label="Inventory Cost" value={`$${totalValue.toFixed(0)}`} />
        <StatCard
          icon={BadgeDollarSign}
          label="Total Profit"
          value={`$${totalProfit.toFixed(0)}`}
          positive={totalProfit > 0}
          sub={soldListings.length > 0 ? `${soldListings.length} sale${soldListings.length !== 1 ? 's' : ''}` : null}
        />
        <StatCard
          icon={AlertCircle}
          label="Pending Retries"
          value={pendingCount}
          alert={pendingCount > 0}
          clickable={pendingCount > 0}
          onClick={() => setShowPending(true)}
        />
      </div>

      {/* Pending Retries Panel */}
      {showPending && (
        <div className="bg-white rounded-lg shadow-sm border border-orange-200 p-6 mb-6">
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-lg font-semibold text-gray-900">Pending Retries</h2>
            <button onClick={() => setShowPending(false)} className="text-gray-400 hover:text-gray-600">
              <X className="w-5 h-5" />
            </button>
          </div>

          {pendingLoading ? (
            <p className="text-sm text-gray-500">Loading...</p>
          ) : pendingRows.length === 0 ? (
            <p className="text-sm text-gray-500">No pending retries.</p>
          ) : (
            <table className="min-w-full text-sm">
              <thead>
                <tr className="text-left text-xs font-medium text-gray-500 uppercase border-b">
                  <th className="pb-2 pr-4">Product</th>
                  <th className="pb-2 pr-4">Action</th>
                  <th className="pb-2 pr-4">Platform</th>
                  <th className="pb-2 pr-4">Tries left</th>
                  <th className="pb-2 pr-4">Next Retry</th>
                  <th className="pb-2 pr-4">Last Error</th>
                  <th className="pb-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {pendingRows.map(row => (
                  <tr key={row.id} className="py-2">
                    <td className="py-2 pr-4">
                      <span className="font-medium">{row.product_name || '—'}</span>
                      {row.sku && <span className="text-gray-400 ml-1 text-xs">{row.sku}</span>}
                      {row.size && <span className="text-gray-400 ml-1 text-xs">sz {row.size}</span>}
                    </td>
                    <td className="py-2 pr-4 capitalize">{row.action}</td>
                    <td className="py-2 pr-4 capitalize">{row.platform}</td>
                    <td className="py-2 pr-4 text-gray-600">
                      {row.attempts === 0 ? 'Not tried yet' : `${row.attempts}/${row.max_attempts} failed`}
                    </td>
                    <td className="py-2 pr-4 text-gray-500 text-xs whitespace-nowrap">
                      {row.next_retry_at ? new Date(row.next_retry_at).toLocaleTimeString() : '—'}
                    </td>
                    <td className="py-2 pr-4 text-red-500 text-xs max-w-xs truncate" title={row.last_error}>
                      {row.last_error || '—'}
                    </td>
                    <td className="py-2">
                      <button
                        onClick={() => deleteMutation.mutate(row.id)}
                        disabled={deleteMutation.isPending}
                        className="text-gray-400 hover:text-red-500 disabled:opacity-40"
                        title="Remove from queue"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* Platform Health */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">Platform Connections</h2>
        <div className="flex space-x-4">
          {['stockx', 'ebay', 'goat'].map(platform => (
            <div key={platform} className="flex items-center space-x-2">
              <PlatformBadge
                platform={platform}
                connected={platforms?.[platform]?.connected}
                status={platforms?.[platform]?.connected ? 'active' : undefined}
              />
            </div>
          ))}
        </div>
      </div>

      {/* Recent Errors */}
      {recentErrors.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-lg p-4 mb-6">
          <h3 className="text-red-800 font-medium mb-2">Recent Sync Errors</h3>
          {recentErrors.slice(0, 3).map(log => (
            <p key={log.id} className="text-sm text-red-600">
              [{log.platform}] {log.action}: {log.message}
            </p>
          ))}
        </div>
      )}

      {/* Recent Sales */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6">
        <h2 className="text-lg font-semibold mb-4">Recent Sales</h2>
        {recentSales.length === 0 ? (
          <p className="text-gray-500 text-sm">No sales yet</p>
        ) : (
          <table className="min-w-full text-sm">
            <thead>
              <tr className="text-left text-xs font-medium text-gray-500 uppercase border-b">
                <th className="pb-2 pr-4">Product</th>
                <th className="pb-2 pr-4">Platform</th>
                <th className="pb-2 pr-4 text-right">Sold</th>
                <th className="pb-2 pr-4 text-right">Cost</th>
                <th className="pb-2 text-right">Profit</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {recentSales.map((sale, i) => {
                const profit = sale.sold_price - (sale.cost_price || 0);
                const hasCost = sale.cost_price != null;
                return (
                  <tr key={i}>
                    <td className="py-2 pr-4 font-medium">{sale.product_name || '—'}</td>
                    <td className="py-2 pr-4 capitalize text-gray-500">{sale.platform}</td>
                    <td className="py-2 pr-4 text-right">${sale.sold_price.toFixed(0)}</td>
                    <td className="py-2 pr-4 text-right text-gray-400">
                      {hasCost ? `$${sale.cost_price.toFixed(0)}` : '—'}
                    </td>
                    <td className={`py-2 text-right font-medium ${hasCost ? (profit >= 0 ? 'text-green-600' : 'text-red-500') : 'text-gray-400'}`}>
                      {hasCost ? `${profit >= 0 ? '+' : ''}$${profit.toFixed(0)}` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function StatCard({ icon: Icon, label, value, alert, positive, clickable, onClick, sub }) {
  const borderColor = alert ? 'border-orange-300' : 'border-gray-200';
  const iconColor = alert ? 'text-orange-500' : positive ? 'text-green-500' : 'text-gray-400';
  const valueColor = alert ? 'text-orange-600' : positive ? 'text-green-600' : 'text-gray-900';
  return (
    <div
      className={`bg-white rounded-lg shadow-sm border p-4 ${borderColor} ${clickable ? 'cursor-pointer hover:bg-orange-50 transition-colors' : ''}`}
      onClick={clickable ? onClick : undefined}
    >
      <div className="flex items-center space-x-3">
        <Icon className={`w-8 h-8 ${iconColor}`} />
        <div>
          <p className="text-sm text-gray-500">{label}</p>
          <p className={`text-2xl font-bold ${valueColor}`}>{value}</p>
          {sub && <p className="text-xs text-gray-400 mt-0.5">{sub}</p>}
        </div>
      </div>
      {clickable && <p className="text-xs text-orange-500 mt-1">Click to view</p>}
    </div>
  );
}
