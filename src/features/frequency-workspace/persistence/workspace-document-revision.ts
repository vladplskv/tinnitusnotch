import { parseJson, recordOrEmpty } from './json';
import type { WorkspaceDocumentCommitRequest } from './workspace-document-store';

export function isWorkspaceRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1;
}

export function readWorkspaceRevision(
  rawValue: string | null,
): number | null | undefined {
  if (rawValue === null) return null;
  const revision = recordOrEmpty(parseJson(rawValue)).revision;
  return isWorkspaceRevision(revision) ? revision : undefined;
}

export function assertWorkspaceCommitRequest(
  request: WorkspaceDocumentCommitRequest,
) {
  const encodedRevision = readWorkspaceRevision(request.rawValue);
  if (encodedRevision !== request.revision) {
    throw new Error(
      'Commit revision must match the encoded workspace revision',
    );
  }
  if (
    request.revision !==
    (request.expectedRevision === null ? 1 : request.expectedRevision + 1)
  ) {
    throw new Error('Workspace revisions must increase by exactly one');
  }
}
