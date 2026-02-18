import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Link2, Link2Off, TestTube, Clock } from 'lucide-react';
import { platformsApi, authApi, syncApi } from '../api';
import { useState } from 'react';
import ConfirmModal from '../components/ConfirmModal';

export default function SettingsPage() {
  const queryClient = useQueryClient();
  const [disconnectTarget, setDisconnectTarget] = useState(null);

  const { data: platforms } = useQuery({
    queryKey: ['platforms'],
    queryFn: () => platformsApi.getStatus().then(r => r.data),
  });

  const { data: syncStatus } = useQuery({
    queryKey: ['syncStatus'],
    queryFn: () => syncApi.getStatus().then(r => r.data),
  });

  const disconnectMutation = useMutation({
    mutationFn: (platform) => platformsApi.disconnect(platform),
    onSuccess: () => {
      queryClient.invalidateQueries(['platforms']);
      setDisconnectTarget(null);
    },
  });

  const testMutation = useMutation({
    mutationFn: (platform) => platformsApi.test(platform),
  });

  const handleConnect = async (platform) => {
    try {
      let res;
      if (platform === 'stockx') {
        res = await authApi.stockxConnect();
      } else if (platform === 'ebay') {
        res = await authApi.ebayConnect();
      }
      if (res?.data?.url) {
        window.open(res.data.url, '_blank');
      }
    } catch (err) {
      alert(err.response?.data?.error || 'Failed to start connection');
    }
  };

  const syncMutation = useMutation({
    mutationFn: () => syncApi.run(),
    onSuccess: () => queryClient.invalidateQueries(['syncStatus']),
  });

  const platformConfigs = [
    { key: 'stockx', label: 'StockX', description: 'Official API - requires developer access' },
    { key: 'ebay', label: 'eBay', description: 'Official API - sandbox available for testing' },
    { key: 'goat', label: 'GOAT', description: 'Coming soon', comingSoon: true },
  ];

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold text-gray-900 mb-6">Settings</h1>

      {/* Platform Connections */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">Platform Connections</h2>
        <div className="space-y-4">
          {platformConfigs.map(({ key, label, description, comingSoon }) => {
            const isConnected = platforms?.[key]?.connected;

            return (
              <div key={key} className="flex items-center justify-between p-3 border rounded-lg">
                <div className="flex items-center space-x-3">
                  <div className={`w-3 h-3 rounded-full ${isConnected ? 'bg-green-400' : 'bg-gray-300'}`} />
                  <div>
                    <span className="font-medium">{label}</span>
                    {comingSoon && (
                      <span className="ml-2 text-xs bg-gray-100 text-gray-500 px-2 py-0.5 rounded-full">
                        Coming Soon
                      </span>
                    )}
                    <p className="text-xs text-gray-400">{description}</p>
                  </div>
                </div>
                <div className="flex space-x-2">
                  {!comingSoon && (
                    <>
                      {isConnected ? (
                        <>
                          <button
                            onClick={() => testMutation.mutate(key)}
                            className="px-3 py-1.5 text-xs border rounded-md hover:bg-gray-50"
                            disabled={testMutation.isPending}
                          >
                            <TestTube className="w-3 h-3 inline mr-1" />
                            Test
                          </button>
                          <button
                            onClick={() => setDisconnectTarget(key)}
                            className="px-3 py-1.5 text-xs text-red-600 border border-red-200 rounded-md hover:bg-red-50"
                          >
                            <Link2Off className="w-3 h-3 inline mr-1" />
                            Disconnect
                          </button>
                        </>
                      ) : (
                        <button
                          onClick={() => handleConnect(key)}
                          className="px-3 py-1.5 text-xs text-blue-600 border border-blue-200 rounded-md hover:bg-blue-50"
                        >
                          <Link2 className="w-3 h-3 inline mr-1" />
                          Connect
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Sync Settings */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-200 p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">Sync Settings</h2>
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="font-medium text-sm">Sync Interval</span>
              <p className="text-xs text-gray-400">How often to check for sales and sync inventory</p>
            </div>
            <select className="border rounded-md px-3 py-1.5 text-sm" defaultValue="5">
              <option value="2">Every 2 minutes</option>
              <option value="5">Every 5 minutes</option>
              <option value="15">Every 15 minutes</option>
              <option value="30">Every 30 minutes</option>
              <option value="60">Every hour</option>
            </select>
          </div>

          <div className="flex items-center justify-between">
            <div>
              <span className="font-medium text-sm">Auto-Delist on Sale</span>
              <p className="text-xs text-gray-400">Automatically delist from other platforms when a sale is detected</p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input type="checkbox" defaultChecked className="sr-only peer" />
              <div className="w-9 h-5 bg-gray-200 peer-focus:ring-2 peer-focus:ring-blue-300 rounded-full peer peer-checked:after:translate-x-full peer-checked:bg-blue-600 after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:rounded-full after:h-4 after:w-4 after:transition-all"></div>
            </label>
          </div>

          <button
            onClick={() => syncMutation.mutate()}
            disabled={syncMutation.isPending || syncStatus?.running}
            className="px-4 py-2 text-sm bg-gray-100 rounded-md hover:bg-gray-200 disabled:opacity-50"
          >
            <Clock className="w-4 h-4 inline mr-1" />
            {syncStatus?.running ? 'Syncing...' : 'Run Sync Now'}
          </button>
        </div>
      </div>

      {/* Disconnect Confirmation */}
      {disconnectTarget && (
        <ConfirmModal
          title={`Disconnect ${disconnectTarget}`}
          message="This will revoke access tokens. You'll need to reconnect to manage listings on this platform."
          confirmLabel="Disconnect"
          onConfirm={() => disconnectMutation.mutate(disconnectTarget)}
          onCancel={() => setDisconnectTarget(null)}
        />
      )}
    </div>
  );
}
