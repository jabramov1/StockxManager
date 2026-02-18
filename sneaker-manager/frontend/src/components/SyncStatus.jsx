import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import { syncApi } from '../api';
import { formatDistanceToNow } from 'date-fns';

export default function SyncStatus() {
  const { data } = useQuery({
    queryKey: ['syncStatus'],
    queryFn: () => syncApi.getStatus().then(r => r.data),
    refetchInterval: 30000, // Poll every 30 seconds
  });

  if (!data) return null;

  return (
    <div className="flex items-center space-x-2 text-sm text-gray-500">
      <RefreshCw className={`w-4 h-4 ${data.running ? 'animate-spin text-blue-500' : ''}`} />
      <span>
        {data.running
          ? 'Syncing...'
          : data.lastSync
            ? `Synced ${formatDistanceToNow(new Date(data.lastSync), { addSuffix: true })}`
            : 'Not synced yet'}
      </span>
      {data.pendingRetries > 0 && (
        <span className="text-orange-500 font-medium">({data.pendingRetries} pending)</span>
      )}
    </div>
  );
}
