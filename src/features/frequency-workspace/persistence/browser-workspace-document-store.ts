import {
  assertWorkspaceCommitRequest,
  readWorkspaceRevision,
} from './workspace-document-revision';
import {
  WORKSPACE_STORAGE_KEY as storageKey,
  type WorkspaceDocumentStore,
} from './workspace-document-store';

type StorageEventHandler = (event: StorageEvent) => void;
type StorageEventTarget = Record<
  'addEventListener' | 'removeEventListener',
  (type: 'storage', listener: StorageEventHandler) => void
>;

export interface BrowserWorkspaceDocumentStoreOptions {
  readonly getStorage?: () => Storage;
  readonly eventTarget?: StorageEventTarget;
}

export function createBrowserWorkspaceDocumentStore(
  options: BrowserWorkspaceDocumentStoreOptions = {},
): WorkspaceDocumentStore {
  const getStorage = options.getStorage ?? (() => window.localStorage);
  const read = () => {
    const storage = getStorage();
    return { storage, rawValue: storage.getItem(storageKey) };
  };

  function access<const T>(operation: () => T) {
    try {
      return operation();
    } catch (cause) {
      return { kind: 'unavailable', cause } as const;
    }
  }

  function writeAtRevision<const T>(
    expected: number | null | undefined,
    write: (storage: Storage) => T,
    validate?: () => void,
  ) {
    const current = access(read);
    if ('cause' in current) return current;
    if (readWorkspaceRevision(current.rawValue) !== expected)
      return { kind: 'conflict', currentRawValue: current.rawValue } as const;
    validate?.();
    return access(() => write(current.storage));
  }

  return {
    load: () =>
      access(() => {
        const { rawValue } = read();
        return rawValue === null
          ? { kind: 'missing' }
          : { kind: 'stored', rawValue };
      }),
    commit: request =>
      writeAtRevision(
        request.expectedRevision,
        storage => {
          storage.setItem(storageKey, request.rawValue);
          return { kind: 'committed', revision: request.revision };
        },
        () => assertWorkspaceCommitRequest(request),
      ),
    remove: revision =>
      writeAtRevision(revision, storage => {
        storage.removeItem(storageKey);
        return { kind: 'removed' };
      }),

    subscribe(listener) {
      const target: StorageEventTarget = options.eventTarget ?? window;
      const handleStorage: StorageEventHandler = event => {
        access(() => {
          if (event.key === storageKey && event.storageArea === getStorage())
            listener({ rawValue: event.newValue });
        });
      };
      target.addEventListener('storage', handleStorage);
      return () => target.removeEventListener('storage', handleStorage);
    },
  };
}
