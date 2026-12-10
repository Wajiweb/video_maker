import { useEffect, useState } from 'react';
import { isOnline, subscribeOnlineStatus } from './capabilities';

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(() => isOnline());

  useEffect(() => subscribeOnlineStatus(setOnline), []);

  return online;
}
