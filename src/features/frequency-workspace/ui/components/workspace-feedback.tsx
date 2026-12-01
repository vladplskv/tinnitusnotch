import type {
  PendingWorkspaceConfirmation,
  WorkspaceIntent,
  WorkspacePersistenceSnapshot,
} from '../../index';
import { formatHz, formatHzShort } from '../format';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from '@ui-sdk/solid/alert-dialog';
import { For, Show, createMemo } from 'solid-js';

interface RecoveryPanelProps {
  readonly persistence: WorkspacePersistenceSnapshot;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}

export function RecoveryPanel(props: RecoveryPanelProps) {
  return (
    <main class="fw fw-centered">
      <section class="fw-notice-panel" aria-labelledby="recovery-heading">
        <p class="fw-brand">Tinnitus Notch</p>
        <h1 id="recovery-heading">
          Не удалось прочитать сохранённые настройки
        </h1>
        <p>
          Звук не запущен, данные не изменены. Скачайте копию данных, если они
          вам нужны, затем попробуйте снова или начните с чистого листа.
        </p>
        <div class="fw-button-row">
          <Button
            type="button"
            onClick={() => props.dispatch({ type: 'retry-persistence' })}
          >
            Попробовать снова
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => props.dispatch({ type: 'download-recovery-data' })}
          >
            Скачать копию данных
          </Button>
          <Button
            type="button"
            variant="ghost"
            class="fw-danger-text"
            onClick={() => props.dispatch({ type: 'request-reset-local-data' })}
          >
            Начать заново
          </Button>
        </div>
        <Show when={props.persistence.errorCode}>
          {code => <p class="fw-help">Код ошибки: {code()}</p>}
        </Show>
      </section>
    </main>
  );
}

interface ConfirmationPanelProps {
  readonly confirmation: PendingWorkspaceConfirmation | null;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}

export function ConfirmationPanel(props: ConfirmationPanelProps) {
  let deletedPreset = false;

  const handleClose = (returnValue: unknown) => {
    const confirmation = props.confirmation;
    if (!confirmation) return;
    deletedPreset =
      confirmation.kind === 'delete-preset' && returnValue === 'confirm';

    if (confirmation.kind === 'am-projection' && returnValue === 'confirm') {
      props.dispatch({
        type: 'confirm-am-projection',
        confirmationId: confirmation.id,
        originRevision: confirmation.originRevision,
      });
      return;
    }

    if (
      confirmation.kind === 'storage-conflict' &&
      (returnValue === 'load-external' || returnValue === 'overwrite-local')
    ) {
      props.dispatch({
        type: 'resolve-storage-conflict',
        confirmationId: confirmation.id,
        originRevision: confirmation.originRevision,
        resolution: returnValue,
      });
      return;
    }

    if (confirmation.kind === 'reset-local-data' && returnValue === 'confirm') {
      props.dispatch({
        type: 'confirm-reset-local-data',
        confirmationId: confirmation.id,
        originRevision: confirmation.originRevision,
      });
      return;
    }

    if (confirmation.kind === 'delete-preset' && returnValue === 'confirm') {
      props.dispatch({
        type: 'confirm-delete-preset',
        confirmationId: confirmation.id,
        originRevision: confirmation.originRevision,
      });
      return;
    }

    if (
      confirmation.kind === 'discard-preset-edits' &&
      returnValue === 'confirm'
    ) {
      props.dispatch({
        type: 'confirm-discard-preset-edits',
        confirmationId: confirmation.id,
        originRevision: confirmation.originRevision,
      });
      return;
    }

    props.dispatch({
      type: 'cancel-confirmation',
      confirmationId: confirmation.id,
    });
  };

  const isDestructive = (confirmation: PendingWorkspaceConfirmation) =>
    confirmation.kind === 'storage-conflict' ||
    confirmation.kind === 'reset-local-data' ||
    confirmation.kind === 'delete-preset' ||
    confirmation.kind === 'discard-preset-edits';

  const confirmationIds = createMemo(() =>
    props.confirmation ? [props.confirmation.id] : [],
  );

  return (
    <For each={confirmationIds()}>
      {() => (
        <Show when={props.confirmation}>
          {confirmation => (
            <AlertDialog
              open
              onOpenChange={(open, details) => {
                if (!open) handleClose(details.returnValue);
              }}
            >
              <AlertDialogBackdrop class="fw-dialog-backdrop" />
              <AlertDialogContent
                class="fw-dialog"
                initialFocus={
                  isDestructive(confirmation())
                    ? '[data-dialog-cancel]'
                    : 'auto'
                }
                finalFocus={() => {
                  if (!deletedPreset) return undefined;
                  deletedPreset = false;
                  return (
                    document.querySelector<HTMLElement>(
                      '[role="dialog"] #sheet-preset-name, [role="dialog"] button',
                    ) ?? undefined
                  );
                }}
              >
                <div class="fw-dialog__body">
                  <Show
                    when={
                      confirmation().kind === 'am-projection'
                        ? (confirmation() as Extract<
                            PendingWorkspaceConfirmation,
                            { kind: 'am-projection' }
                          >)
                        : null
                    }
                  >
                    {amConfirmation => (
                      <>
                        <AlertDialogTitle>
                          Подтвердите рабочую полосу
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          Ваша частота{' '}
                          <strong>
                            {formatHz(amConfirmation().exactFrequencyHz)}
                          </strong>{' '}
                          остаётся без изменений. АМ-терапия будет работать с
                          октавой вокруг ближайшей поддерживаемой частоты{' '}
                          <strong>
                            {formatHzShort(
                              amConfirmation().projectedFrequencyHz,
                            )}
                          </strong>
                          . Если терапия уже идёт, полоса сменится плавно.
                        </AlertDialogDescription>
                        <div class="fw-button-row">
                          <AlertDialogClose
                            value="confirm"
                            render={closeProps => (
                              <Button {...closeProps}>Подтвердить</Button>
                            )}
                          />
                          <CancelButton />
                        </div>
                      </>
                    )}
                  </Show>

                  <Show when={confirmation().kind === 'storage-conflict'}>
                    <AlertDialogTitle>
                      Настройки изменились в другой вкладке
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      Выберите, какую версию оставить. Пока вы не выберете, звук
                      не запустится.
                    </AlertDialogDescription>
                    <div class="fw-button-row">
                      <AlertDialogClose
                        value="load-external"
                        data-agent-confirm="Отбрасывает несохранённые изменения в этой вкладке и загружает версию из другой"
                        render={closeProps => (
                          <Button {...closeProps}>
                            Взять из другой вкладки
                          </Button>
                        )}
                      />
                      <AlertDialogClose
                        value="overwrite-local"
                        data-agent-confirm="Перезаписывает настройки, сохранённые в другой вкладке"
                        render={closeProps => (
                          <Button {...closeProps} variant="outline">
                            Оставить эти
                          </Button>
                        )}
                      />
                      <CancelButton />
                    </div>
                  </Show>

                  <Show when={confirmation().kind === 'reset-local-data'}>
                    <AlertDialogTitle>
                      Удалить все сохранённые настройки?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      Сессия и все пресеты в этом браузере будут удалены без
                      возможности восстановить. Если данные нужны, сначала
                      скачайте копию.
                    </AlertDialogDescription>
                    <div class="fw-button-row">
                      <AlertDialogClose
                        value="confirm"
                        data-agent-confirm="Удаляет сессию и все сохранённые пресеты в этом браузере"
                        render={closeProps => (
                          <Button {...closeProps} variant="destructive">
                            Удалить всё
                          </Button>
                        )}
                      />
                      <CancelButton />
                    </div>
                  </Show>

                  <Show
                    when={
                      confirmation().kind === 'delete-preset'
                        ? (confirmation() as Extract<
                            PendingWorkspaceConfirmation,
                            { kind: 'delete-preset' }
                          >)
                        : null
                    }
                  >
                    {deleteConfirmation => (
                      <>
                        <AlertDialogTitle>Удалить пресет?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Пресет «{deleteConfirmation().presetName}» будет
                          удалён. Вернуть его не получится.
                        </AlertDialogDescription>
                        <div class="fw-button-row">
                          <AlertDialogClose
                            value="confirm"
                            data-agent-confirm="Удаляет выбранный пресет без возможности восстановления"
                            render={closeProps => (
                              <Button {...closeProps} variant="destructive">
                                Удалить пресет
                              </Button>
                            )}
                          />
                          <CancelButton />
                        </div>
                      </>
                    )}
                  </Show>

                  <Show when={confirmation().kind === 'discard-preset-edits'}>
                    <AlertDialogTitle>
                      Отбросить несохранённые изменения?
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      Вы меняли настройки открытого пресета и не сохранили их.
                      Если продолжить, эти изменения пропадут.
                    </AlertDialogDescription>
                    <div class="fw-button-row">
                      <AlertDialogClose
                        value="confirm"
                        data-agent-confirm="Отбрасывает несохранённые изменения открытого пресета"
                        render={closeProps => (
                          <Button {...closeProps}>Отбросить</Button>
                        )}
                      />
                      <CancelButton />
                    </div>
                  </Show>
                </div>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </Show>
      )}
    </For>
  );
}

function CancelButton() {
  return (
    <AlertDialogClose
      value="cancel"
      data-dialog-cancel=""
      render={closeProps => (
        <Button {...closeProps} variant="ghost">
          Отмена
        </Button>
      )}
    />
  );
}
