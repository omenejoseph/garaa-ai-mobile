import type { FirebaseApp } from 'firebase/app';
import { getDatabase, goOffline, goOnline } from 'firebase/database';

import { firebaseLog } from '@/src/firebase/logging';

/**
 * Firebase RTDB shares one WebSocket per `getDatabase(app)`. `goOffline` / `goOnline` are global
 * for that instance: if one screen calls `goOffline` while another still has listeners, all
 * subscriptions break. Use retain/release so the DB stays online until the last consumer tears down.
 */
let syncRetainCount = 0;

export function retainRtdbSyncConnection(app: FirebaseApp): () => void {
  const db = getDatabase(app);
  syncRetainCount += 1;
  if (syncRetainCount === 1) {
    goOnline(db);
    firebaseLog('rtdb_sync', 'goOnline (first consumer)');
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    syncRetainCount = Math.max(0, syncRetainCount - 1);
    if (syncRetainCount === 0) {
      try {
        goOffline(db);
        firebaseLog('rtdb_sync', 'goOffline (last consumer)');
      } catch {
        /* ignore */
      }
    }
  };
}
