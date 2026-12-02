import type { WorkspaceProps } from './components/controls';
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
import { ConsoleModules } from './components/console';
import { createHearingCheck } from './components/hearing-check';
import { PlayerBar } from './components/player-bar';
import { PresetPanel } from './components/presets-panel';
import {
  ConfirmationPanel,
  RecoveryPanel,
  WorkspaceBooting,
} from './components/workspace-feedback';
import './frequency-workspace.css';

export type FrequencyWorkspaceViewProps = Pick<
  WorkspaceProps,
  'snapshot' | 'dispatch' | 'readSpectrum'
>;

type Section = 'console' | 'coach';

export function FrequencyWorkspaceView(props: FrequencyWorkspaceViewProps) {
  const [section, setSection] = createSignal<Section>('console');
  const [presetsOpen, setPresetsOpen] = createSignal(false);
  const readySession = () => {
    const { phase, session, selectedFilter } = props.snapshot;
    return phase === 'ready' && session && selectedFilter
      ? { session, selectedFilter }
      : null;
  };

  createEffect(
    () => props.snapshot.loadedPresetId,
    (loadedPresetId, previousId) => {
      if (loadedPresetId !== null && loadedPresetId !== previousId) {
        setSection('console');
        setPresetsOpen(false);
      }
    },
  );

  function ReadyWorkspace(props: WorkspaceProps) {
    const check = createHearingCheck(props);
    const go = (next: Section) => {
      if (next !== section()) check.finish();
      setSection(next);
      window.scrollTo({ top: 0 });
    };

    return (
      <Tabs
        class="fw-app phone:pt-14 phone:pb-44 phone:has-[.fw-player]:pb-60 min-h-dvh px-4 pt-15 pb-12 has-[.fw-player]:pb-30"
        data-tab={section()}
        value={section()}
        onValueChange={next => {
          if (next === 'console' || next === 'coach') go(next);
        }}
      >
        <div class="fw-device phone:max-w-[28rem] phone:p-0 mx-auto my-0 max-w-[78rem] px-5 pt-4 pb-5">
          <header class="fw-app-top phone:px-0 flex items-center gap-4 px-2 pt-1 pb-4">
            <h1 class="mr-auto text-(length:--text-sm) font-bold whitespace-nowrap">
              Tinnitus Notch
            </h1>
            <TabsList class="fw-tabs" aria-label="Разделы">
              <TabsTab value="console">Пульт</TabsTab>
              <TabsTab value="coach">Тренер</TabsTab>
            </TabsList>
            <Dialog open={presetsOpen()} onOpenChange={setPresetsOpen}>
              <DialogTrigger class="fw-key fw-key--sm">Пресеты</DialogTrigger>
              <DialogBackdrop class="fw-dialog-backdrop fixed inset-0 z-50 m-0 size-auto p-0" />
              <DialogContent class="fw-dialog fw-dialog--sheet fixed inset-0 z-50 m-auto h-fit overflow-y-auto overscroll-contain p-0">
                <div class="fw-dialog__body grid gap-4 p-6">
                  <div class="flex items-center justify-between">
                    <DialogTitle class="text-(length:--text-lg) leading-[1.25] font-semibold tracking-[-0.015em]">
                      Пресеты
                    </DialogTitle>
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
                  <PresetPanel {...props} />
                </div>
              </DialogContent>
            </Dialog>
          </header>

          <Show when={props.snapshot.persistence.status === 'unavailable'}>
            <div
              class="fw-warning mb-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-3 rounded-(--radius-key) border border-(--amber) bg-(--amber-soft) px-4 py-3.5 text-(length:--text-sm)"
              role="status"
            >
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
              <div class="fw-console phone:gap-6 grid gap-3.5">
                <ConsoleModules {...props} check={check} />
              </div>
            </TabsPanel>

            <TabsPanel value="coach">
              <div class="fw-coach-panel phone:p-0 mx-auto my-0 max-w-[34rem] px-2 pt-4 pb-8">
                <Coach {...props} check={check} onDone={() => go('console')} />
              </div>
            </TabsPanel>
          </main>

          <footer>
            <p class="fw-caption fw-disclaimer mt-10 max-w-[40rem]">
              Это экспериментальный звуковой инструмент, а не лечение. Он не
              измеряет громкость в наушниках и не проверяет слух. Начинайте с
              низкой системной громкости и сразу останавливайте звук, если он
              неприятен.
            </p>
          </footer>
        </div>

        <Show when={check.index() === null}>
          <PlayerBar {...props} />
        </Show>
      </Tabs>
    );
  }

  return (
    <Show
      when={props.snapshot.phase !== 'booting'}
      fallback={<WorkspaceBooting />}
    >
      <Show
        when={readySession()}
        fallback={
          <RecoveryPanel
            persistence={props.snapshot.persistence}
            dispatch={props.dispatch}
          />
        }
      >
        {ready => <ReadyWorkspace {...props} {...ready()} />}
      </Show>
      <ConfirmationPanel
        confirmation={props.snapshot.pendingConfirmation}
        dispatch={props.dispatch}
      />
    </Show>
  );
}
