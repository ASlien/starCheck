import { useMemo, useSyncExternalStore } from 'react';
import * as controller from './controller';
import { useAssertInProvider } from './context';
import { getState, subscribe } from './store';
import type { RepoDataController } from './types';

export function useRepoData(): RepoDataController {
  useAssertInProvider();
  const data = useSyncExternalStore(
    subscribe,
    () => getState().data,
    () => getState().data,
  );

  return useMemo<RepoDataController>(
    () => ({
      ready: data.ready,
      rows: data.rows,
      summary: data.summary,
      metaUpdatingRepoIds: data.metaUpdatingRepoIds,
      dataError: data.dataError,
      reload: controller.reloadData,
      setCategory: controller.setCategory,
      resetCategory: controller.resetCategory,
      setBaseline: controller.setBaseline,
      resetBaseline: controller.resetBaseline,
      loadRepoReleases: controller.loadRepoReleases,
      clearDataError: controller.clearDataError,
    }),
    [data],
  );
}
