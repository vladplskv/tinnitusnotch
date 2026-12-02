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
import { For, Show, type ComponentProps, type ParentProps } from 'solid-js';

function WorkspaceNotice(
  props: ParentProps<{ id: string; title: string; busy?: boolean }>,
) {
  return (
    <main
      class="fw grid min-h-dvh place-items-center p-4"
      aria-busy={props.busy ? 'true' : undefined}
    >
      <section
        class="fw-notice-panel grid w-[min(100%,34rem)] gap-4"
        aria-labelledby={props.id}
      >
        <p class="fw-brand inline-flex items-center gap-2.5 text-(length:--text-sm) font-semibold tracking-[-0.01em] whitespace-nowrap">
          Tinnitus Notch
        </p>
        <Show when={props.busy}>
          <div
            class="fw-notice-panel__pulse mt-6 h-[3px] rounded-[2px]"
            aria-hidden="true"
          />
        </Show>
        <h1
          class="mt-3 text-(length:--text-xl) leading-[1.15] font-medium tracking-[-0.025em]"
          id={props.id}
        >
          {props.title}
        </h1>
        {props.children}
      </section>
    </main>
  );
}

export function WorkspaceBooting(props: { id?: string }) {
  return (
    <WorkspaceNotice
      busy
      id={props.id ?? 'workspace-booting-heading'}
      title="Загружаем настройки"
    >
      <p>Звук не включится сам: вы запустите его, когда будете готовы.</p>
    </WorkspaceNotice>
  );
}

const recoveryActions = [
  { type: 'retry-persistence', label: 'Попробовать снова', variant: 'default' },
  {
    type: 'download-recovery-data',
    label: 'Скачать копию данных',
    variant: 'outline',
  },
  {
    type: 'request-reset-local-data',
    label: 'Начать заново',
    variant: 'ghost',
  },
] as const;

interface RecoveryPanelProps {
  readonly persistence: WorkspacePersistenceSnapshot;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}

export function RecoveryPanel(props: RecoveryPanelProps) {
  return (
    <WorkspaceNotice
      id="recovery-heading"
      title="Не удалось прочитать сохранённые настройки"
    >
      <p>
        Звук не запущен, данные не изменены. Скачайте копию данных, если они вам
        нужны, затем попробуйте снова или начните с чистого листа.
      </p>
      <div class="fw-button-row flex flex-wrap gap-2">
        {recoveryActions.map(({ type, label, variant }) => (
          <Button
            type="button"
            variant={variant}
            class={
              type === 'request-reset-local-data' ? 'fw-danger-text' : undefined
            }
            onClick={() => props.dispatch({ type })}
          >
            {label}
          </Button>
        ))}
      </div>
      <Show when={props.persistence.errorCode}>
        {code => <p class="fw-help">Код ошибки: {code()}</p>}
      </Show>
    </WorkspaceNotice>
  );
}

interface ConfirmationPanelProps {
  readonly confirmation: PendingWorkspaceConfirmation | null;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}

export function ConfirmationPanel(props: ConfirmationPanelProps) {
  let deletedPreset = false;

  const handleClose = (returnValue?: unknown) => {
    const confirmation = props.confirmation;
    if (!confirmation) return;
    deletedPreset =
      confirmation.kind === 'delete-preset' && returnValue === 'confirm';

    const revision = {
      confirmationId: confirmation.id,
      originRevision: confirmation.originRevision,
    };
    if (returnValue === 'confirm' && confirmation.kind !== 'storage-conflict') {
      props.dispatch({ type: `confirm-${confirmation.kind}`, ...revision });
      return;
    }
    if (
      confirmation.kind === 'storage-conflict' &&
      (returnValue === 'load-external' || returnValue === 'overwrite-local')
    ) {
      props.dispatch({
        type: 'resolve-storage-conflict',
        ...revision,
        resolution: returnValue,
      });
      return;
    }

    props.dispatch({
      type: 'cancel-confirmation',
      confirmationId: confirmation.id,
    });
  };

  return (
    <For
      each={props.confirmation ? [props.confirmation] : []}
      keyed={item => item.id}
    >
      {confirmation => (
        <AlertDialog
          open
          onDismissAttempt={({ reason }) => {
            if (reason === 'outside-press') handleClose();
          }}
          onOpenChange={(open, details) => {
            if (!open) handleClose(details.returnValue);
          }}
        >
          <AlertDialogBackdrop class="fw-dialog-backdrop fixed inset-0 z-50 m-0 size-auto p-0" />
          <AlertDialogContent
            class="fw-dialog fixed inset-0 z-50 m-auto h-fit overflow-y-auto overscroll-contain p-0"
            initialFocus={
              confirmation().kind !== 'am-projection'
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
            <div class="fw-dialog__body grid gap-4 p-6">
              <ConfirmationBody confirmation={confirmation()} />
            </div>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </For>
  );
}

interface ConfirmationAction {
  title: string;
  action: string;
  description?: string;
  value?: string;
  warning?: string;
  destructive?: boolean;
}

const dialogCopy: Record<
  PendingWorkspaceConfirmation['kind'],
  ConfirmationAction
> = {
  'am-projection': {
    title: 'Подтвердите рабочую полосу',
    action: 'Подтвердить',
  },
  'storage-conflict': {
    value: 'load-external',
    title: 'Настройки изменились в другой вкладке',
    description:
      'Выберите, какую версию оставить. Пока вы не выберете, звук не запустится.',
    action: 'Взять из другой вкладки',
    warning:
      'Отбрасывает несохранённые изменения в этой вкладке и загружает версию из другой',
  },
  'reset-local-data': {
    destructive: true,
    title: 'Удалить все сохранённые настройки?',
    description:
      'Сессия и все пресеты в этом браузере будут удалены без возможности восстановить. Если данные нужны, сначала скачайте копию.',
    action: 'Удалить всё',
    warning: 'Удаляет сессию и все сохранённые пресеты в этом браузере',
  },
  'delete-preset': {
    destructive: true,
    title: 'Удалить пресет?',
    action: 'Удалить пресет',
    warning: 'Удаляет выбранный пресет без возможности восстановления',
  },
  'discard-preset-edits': {
    title: 'Отбросить несохранённые изменения?',
    description:
      'Вы меняли настройки открытого пресета и не сохранили их. Если продолжить, эти изменения пропадут.',
    action: 'Отбросить',
    warning: 'Отбрасывает несохранённые изменения открытого пресета',
  },
};

function DialogAction(
  props: ParentProps<{
    value: string;
    warning?: string;
    variant?: ComponentProps<typeof Button>['variant'];
  }>,
) {
  return (
    <AlertDialogClose
      value={props.value}
      data-agent-confirm={props.warning}
      data-dialog-cancel={props.value === 'cancel' ? '' : undefined}
      render={close => (
        <Button {...close} variant={props.variant}>
          {props.children}
        </Button>
      )}
    />
  );
}

function ConfirmationBody(props: {
  confirmation: PendingWorkspaceConfirmation;
}) {
  const copy = () => dialogCopy[props.confirmation.kind];
  const description = () => {
    const confirmation = props.confirmation;
    switch (confirmation.kind) {
      case 'am-projection':
        return (
          <>
            Ваша частота{' '}
            <strong>{formatHz(confirmation.exactFrequencyHz)}</strong> остаётся
            без изменений. АМ-терапия будет работать с октавой вокруг ближайшей
            поддерживаемой частоты{' '}
            <strong>{formatHzShort(confirmation.projectedFrequencyHz)}</strong>.
            Если терапия уже идёт, полоса сменится плавно.
          </>
        );
      case 'delete-preset':
        return (
          <>
            Пресет «{confirmation.presetName}» будет удалён. Вернуть его не
            получится.
          </>
        );
      default:
        return dialogCopy[confirmation.kind].description;
    }
  };
  return (
    <>
      <AlertDialogTitle class="text-(length:--text-lg) leading-[1.25] font-semibold tracking-[-0.015em]">
        {copy().title}
      </AlertDialogTitle>
      <AlertDialogDescription class="text-muted-foreground [&_strong]:text-foreground [&_strong]:font-medium">
        {description()}
      </AlertDialogDescription>
      <div class="fw-button-row mt-2 flex flex-wrap gap-2">
        <DialogAction
          value={copy().value ?? 'confirm'}
          warning={copy().warning}
          variant={copy().destructive ? 'destructive' : 'default'}
        >
          {copy().action}
        </DialogAction>
        <Show when={props.confirmation.kind === 'storage-conflict'}>
          <DialogAction
            value="overwrite-local"
            warning="Перезаписывает настройки, сохранённые в другой вкладке"
            variant="outline"
          >
            Оставить эти
          </DialogAction>
        </Show>
        <DialogAction value="cancel" variant="ghost">
          Отмена
        </DialogAction>
      </div>
    </>
  );
}
