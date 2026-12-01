import type {
  FrequencyWorkspace,
  TherapyFilterDescription,
  TherapySession,
  WorkspaceSnapshot,
} from '../index';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@ui-sdk/solid/dialog';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@ui-sdk/solid/tabs';
import { Show, createEffect, createSignal } from 'solid-js';
import { Coach } from './components/coach';
import { ConsoleModules, ScreenModule } from './components/console';
import { createHearingCheck } from './components/hearing-check';
import { PlayerBar } from './components/player-bar';
import { PresetCreateForm, PresetList } from './components/presets-panel';
import {
  ConfirmationPanel,
  RecoveryPanel,
} from './components/workspace-feedback';
import './frequency-workspace.css';

export interface FrequencyWorkspaceViewProps {
  readonly snapshot: WorkspaceSnapshot;
  readonly dispatch: FrequencyWorkspace['dispatch'];
  readonly readSpectrum: FrequencyWorkspace['readSpectrum'];
}

type Section = 'console' | 'coach';

export function FrequencyWorkspaceView(props: FrequencyWorkspaceViewProps) {
  const [section, setSection] = createSignal<Section>('console');
  const [presetsOpen, setPresetsOpen] = createSignal(false);
  let observedLoadedPresetId: string | null = null;

  createEffect(
    () => props.snapshot.loadedPresetId,
    loadedPresetId => {
      if (
        loadedPresetId !== null &&
        loadedPresetId !== observedLoadedPresetId
      ) {
        setSection('console');
        setPresetsOpen(false);
      }
      observedLoadedPresetId = loadedPresetId;
    },
  );

  return (
    <Show
      when={props.snapshot.phase !== 'booting'}
      fallback={<WorkspaceBooting />}
    >
      <Show
        when={
          props.snapshot.phase === 'ready' &&
          props.snapshot.session &&
          props.snapshot.selectedFilter
            ? {
                session: props.snapshot.session!,
                selectedFilter: props.snapshot.selectedFilter!,
              }
            : null
        }
        fallback={
          <RecoveryPanel
            persistence={props.snapshot.persistence}
            dispatch={props.dispatch}
          />
        }
      >
        {ready => (
          <ReadyWorkspace
            snapshot={props.snapshot}
            session={ready().session}
            selectedFilter={ready().selectedFilter}
            section={section()}
            setSection={setSection}
            presetsOpen={presetsOpen()}
            setPresetsOpen={setPresetsOpen}
            dispatch={props.dispatch}
            readSpectrum={props.readSpectrum}
          />
        )}
      </Show>
      <ConfirmationPanel
        confirmation={props.snapshot.pendingConfirmation}
        dispatch={props.dispatch}
      />
    </Show>
  );
}

interface ReadyWorkspaceProps extends FrequencyWorkspaceViewProps {
  readonly session: TherapySession;
  readonly selectedFilter: TherapyFilterDescription;
  readonly section: Section;
  readonly setSection: (section: Section) => void;
  readonly presetsOpen: boolean;
  readonly setPresetsOpen: (open: boolean) => void;
}

function ReadyWorkspace(props: ReadyWorkspaceProps) {
  const check = createHearingCheck(props);
  const capabilities = () => props.snapshot.capabilities;
  const go = (next: Section) => {
    if (next !== props.section) check.finish();
    props.setSection(next);
    window.scrollTo({ top: 0 });
  };

  return (
    <Tabs
      class="fw-app"
      data-tab={props.section}
      value={props.section}
      onValueChange={next => {
        if (next === 'console' || next === 'coach') go(next);
      }}
    >
      <div class="fw-device">
        <header class="fw-app-top">
          <h1 class="fw-app-brand">Tinnitus Notch</h1>
          <TabsList class="fw-tabs" aria-label="Разделы">
            <TabsTab value="console">Пульт</TabsTab>
            <TabsTab value="coach">Тренер</TabsTab>
          </TabsList>
          <Dialog open={props.presetsOpen} onOpenChange={props.setPresetsOpen}>
            <DialogTrigger class="fw-key fw-key--sm">Пресеты</DialogTrigger>
            <DialogBackdrop class="fw-dialog-backdrop" />
            <DialogContent class="fw-dialog fw-dialog--sheet">
              <div class="fw-dialog__body">
                <div class="fw-sheet__header">
                  <DialogTitle>Пресеты</DialogTitle>
                  <DialogClose
                    render={closeProps => (
                      <Button {...closeProps} variant="ghost" size="sm">
                        Закрыть
                      </Button>
                    )}
                  />
                </div>
                <DialogDescription class="fw-help">
                  Пресет хранит частоту, громкость и один выбранный звук с его
                  настройками. Открытие пресета не включает звук.
                </DialogDescription>
                <PresetList
                  presets={props.snapshot.presets}
                  dirtyPresetId={props.snapshot.dirtyPresetId}
                  loadedPresetId={props.snapshot.loadedPresetId}
                  selectedFilterId={props.session.selectedFilterId}
                  canSave={capabilities().canSavePreset}
                  canLoad={capabilities().canLoadPreset}
                  dispatch={props.dispatch}
                />
                <div class="fw-sheet__create">
                  <h3>Сохранить текущую настройку</h3>
                  <PresetCreateForm
                    id="sheet-preset-name"
                    presets={props.snapshot.presets}
                    canSave={capabilities().canSavePreset}
                    dispatch={props.dispatch}
                  />
                </div>
              </div>
            </DialogContent>
          </Dialog>
        </header>

        <Show when={props.snapshot.persistence.status === 'unavailable'}>
          <div class="fw-warning" role="status">
            <span>
              Браузер не даёт сохранять настройки. Они действуют, пока открыта
              эта вкладка.
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => props.dispatch({ type: 'retry-persistence' })}
            >
              Попробовать снова
            </Button>
          </div>
        </Show>

        <main>
          <TabsPanel value="console">
            <div class="fw-console">
              <ScreenModule {...props} check={check} />
              <ConsoleModules {...props} check={check} />
            </div>
          </TabsPanel>

          <TabsPanel value="coach">
            <div class="fw-coach-panel">
              <Coach {...props} check={check} onDone={() => go('console')} />
            </div>
          </TabsPanel>
        </main>

        <footer>
          <p class="fw-disclaimer">
            Это экспериментальный звуковой инструмент, а не лечение. Он не
            измеряет громкость в наушниках и не проверяет слух. Начинайте с
            низкой системной громкости и сразу останавливайте звук, если он
            неприятен.
          </p>
        </footer>
      </div>

      <Show when={check.index() === null}>
        <PlayerBar
          snapshot={props.snapshot}
          session={props.session}
          dispatch={props.dispatch}
        />
      </Show>
    </Tabs>
  );
}

function WorkspaceBooting() {
  return (
    <main class="fw fw-centered" aria-busy="true">
      <section
        class="fw-notice-panel"
        aria-labelledby="workspace-booting-heading"
      >
        <p class="fw-brand">Tinnitus Notch</p>
        <div class="fw-notice-panel__pulse" aria-hidden="true" />
        <h1 id="workspace-booting-heading">Загружаем настройки</h1>
        <p>Звук не включится сам: вы запустите его, когда будете готовы.</p>
      </section>
    </main>
  );
}
