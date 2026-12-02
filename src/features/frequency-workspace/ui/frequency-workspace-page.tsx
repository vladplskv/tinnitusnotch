import { createFrequencyWorkspace, type FrequencyWorkspace } from '../index';
import { Show, createSignal, onSettled } from 'solid-js';
import { FrequencyWorkspaceView } from './frequency-workspace-view';
import { WorkspaceBooting } from './components/workspace-feedback';

export default function FrequencyWorkspacePage() {
  const [workspace, setWorkspace] = createSignal<{
    model: FrequencyWorkspace;
    snapshot: FrequencyWorkspace['getSnapshot'];
  } | null>(null);

  onSettled(() => {
    if (typeof window === 'undefined') return;
    const model = createFrequencyWorkspace();
    const [snapshot, setSnapshot] = createSignal(model.getSnapshot());
    const unsubscribe = model.subscribe(setSnapshot);
    setWorkspace({ model, snapshot });
    return () => {
      unsubscribe();
      void model.dispose();
    };
  });

  return (
    <Show
      when={workspace()}
      fallback={<WorkspaceBooting id="workspace-status" />}
    >
      {ready => (
        <FrequencyWorkspaceView
          {...ready().model}
          snapshot={ready().snapshot()}
        />
      )}
    </Show>
  );
}
