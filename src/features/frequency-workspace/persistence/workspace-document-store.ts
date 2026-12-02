export const WORKSPACE_STORAGE_KEY = 'tinnitusnotch.workspace.v1';

type Unavailable = { readonly kind: 'unavailable'; readonly cause: unknown };
type WriteFailure =
  | Unavailable
  | { readonly kind: 'conflict'; readonly currentRawValue: string | null };

export type WorkspaceDocumentLoadResult =
  | { readonly kind: 'missing' }
  | { readonly kind: 'stored'; readonly rawValue: string }
  | Unavailable;

export interface WorkspaceDocumentCommitRequest {
  readonly rawValue: string;
  readonly revision: number;
  readonly expectedRevision: number | null;
}

export type WorkspaceDocumentCommitResult =
  | { readonly kind: 'committed'; readonly revision: number }
  | WriteFailure;

export type WorkspaceDocumentRemoveResult =
  | { readonly kind: 'removed' }
  | WriteFailure;

export interface WorkspaceDocumentExternalChange {
  readonly rawValue: string | null;
}

export interface WorkspaceDocumentStore {
  load(): WorkspaceDocumentLoadResult;
  commit(
    request: WorkspaceDocumentCommitRequest,
  ): WorkspaceDocumentCommitResult;
  remove(
    expectedRevision: number | null | undefined,
  ): WorkspaceDocumentRemoveResult;
  subscribe(
    listener: (change: WorkspaceDocumentExternalChange) => void,
  ): () => void;
}
