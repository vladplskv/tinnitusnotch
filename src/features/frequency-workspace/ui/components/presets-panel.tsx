import type { TherapyPreset, WorkspacePresetEntry } from '../../index';
import type { SessionProps } from './controls';
import {
  isTherapyPresetNameTaken,
  availablePresets,
  presetMetadata,
} from '../../model/preset';
import { FILTER_COPY, formatHzShort } from '../format';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@ui-sdk/solid/field';
import { Input } from '@ui-sdk/solid/input';
import { For, Show, createMemo, createSignal } from 'solid-js';

export function PresetPanel(props: SessionProps) {
  const available = createMemo(() => availablePresets(props.snapshot.presets));
  const rows = createMemo(() => keyedPresetEntries(props.snapshot.presets));
  const [name, setName] = createSignal('');
  const taken = () => isTherapyPresetNameTaken(name(), available());
  const canSubmit = () =>
    props.snapshot.capabilities.canSavePreset &&
    name().trim() !== '' &&
    !taken();

  const save = (event: SubmitEvent) => {
    event.preventDefault();
    if (!canSubmit()) return;
    props.dispatch({ type: 'create-preset', name: name().trim() });
    setName('');
  };

  return (
    <>
      <Show
        when={rows().length}
        fallback={
          <p class="fw-empty border-border rounded-lg border border-dashed p-4">
            Пресетов пока нет. Настройте звук и сохраните его здесь, чтобы в
            следующий раз начать в одно нажатие.
          </p>
        }
      >
        <ul class="grid gap-2.5">
          <For each={rows()} keyed={row => row.key}>
            {row => (
              <li>
                <PresetCard
                  {...props}
                  entry={row().entry}
                  presets={available()}
                />
              </li>
            )}
          </For>
        </ul>
      </Show>
      <div class="fw-sheet__create mt-2 border-t border-t-(--line) pt-5">
        <h3 class="mb-3 text-(length:--text-md) font-semibold">
          Сохранить текущую настройку
        </h3>
        <form class="grid max-w-xl" onSubmit={save}>
          <Field class="grid max-w-xl" invalid={taken() ? true : undefined}>
            <FieldLabel class="mb-2.5 block text-(length:--text-sm) font-medium">
              Название нового пресета
            </FieldLabel>
            <div class="fw-preset-create__row narrow:flex-col flex gap-2">
              <Input
                id="sheet-preset-name"
                class="fw-input min-h-11 w-full rounded-(--radius-key) px-3.5 py-2"
                type="text"
                maxlength={60}
                placeholder="Например, «Вечер, правое ухо»"
                value={name()}
                onValueChange={setName}
              />
              <Button
                type="submit"
                class="h-11"
                variant="outline"
                disabled={!canSubmit()}
              >
                Сохранить пресет
              </Button>
            </div>
            <Show when={taken()}>
              <FieldError match class="fw-help mt-2">
                {NAME_TAKEN_TEXT}
              </FieldError>
            </Show>
            <Show when={!props.snapshot.capabilities.canSavePreset}>
              <FieldDescription class="fw-help mt-2">
                Сохранить можно, когда выбранный звук готов к запуску и
                локальное хранилище доступно.
              </FieldDescription>
            </Show>
          </Field>
        </form>
      </div>
    </>
  );
}

function keyedPresetEntries(entries: readonly WorkspacePresetEntry[]) {
  const counts = new Map<string, number>();
  return entries.map(entry => {
    const id = presetMetadata(entry).id;
    const base = JSON.stringify([entry.kind, id]);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    return { key: `${base}:${seen}`, entry };
  });
}

const NAME_TAKEN_TEXT = 'Пресет с таким названием уже есть.';

function PresetBadge(props: { text: 'открыт' | 'изменён' | 'недоступен' }) {
  return (
    <span
      class={`fw-badge rounded-[999px] px-2.5 py-0.5 text-(length:--text-xs) whitespace-nowrap tabular-nums ${props.text === 'открыт' ? 'fw-badge--done bg-foreground text-primary-foreground' : 'fw-badge--todo bg-(--amber-soft) text-(--amber-text)'}`}
    >
      {props.text}
    </span>
  );
}

const UNAVAILABLE_REASONS = {
  'unknown-filter': 'Этот звук не поддерживается текущей версией',
  'newer-version': 'Создан более новой версией приложения',
  'invalid-data': 'Данные пресета повреждены',
};

function PresetCard(
  props: SessionProps & {
    entry: WorkspacePresetEntry;
    presets: readonly TherapyPreset[];
  },
) {
  const metadata = () => presetMetadata(props.entry);
  const preset = () =>
    props.entry.kind === 'available' ? props.entry.preset : null;
  const unavailable = () =>
    props.entry.kind === 'unavailable' ? props.entry : null;
  const loaded = () => props.snapshot.loadedPresetId === metadata().id;
  const dirty = () => props.snapshot.dirtyPresetId === metadata().id;
  const otherFilter = () =>
    props.session.selectedFilterId !== preset()?.filterId;
  const savedName = createMemo(() => metadata().name);
  const [name, setName] = createSignal(savedName);
  const taken = () =>
    isTherapyPresetNameTaken(name(), props.presets, metadata().id);
  const renamed = () =>
    name().trim() !== '' && name().trim() !== savedName() && !taken();
  const rename = () =>
    props.dispatch({
      type: 'rename-preset',
      id: metadata().id,
      name: name().trim(),
    });
  function PresetAction(action: {
    kind: 'load' | 'update' | 'revert' | 'delete';
    disabled?: boolean;
  }) {
    const kind = action.kind;
    const ghost = kind === 'delete' || kind === 'revert';
    const labels = {
      load: 'Открыть',
      update: 'Сохранить изменения',
      revert: 'Вернуть как было',
      delete: 'Удалить',
    };
    return (
      <Button
        size="sm"
        type="button"
        disabled={action.disabled}
        variant={ghost ? 'ghost' : 'default'}
        class={kind === 'delete' ? 'fw-danger-text' : undefined}
        onClick={() =>
          props.dispatch({ type: `${kind}-preset`, id: metadata().id })
        }
      >
        {labels[kind]}
      </Button>
    );
  }

  return (
    <article
      class="fw-preset border-border bg-background grid gap-1.5 rounded-(--radius-key) border px-3.5 pt-3 pb-3.5 aria-disabled:opacity-75"
      data-loaded={preset() && loaded() ? 'true' : undefined}
      aria-disabled={unavailable() ? 'true' : undefined}
    >
      <Show
        when={preset()}
        fallback={
          <div class="flex items-center gap-2">
            <strong class="flex-1 font-semibold">{metadata().name}</strong>
            <PresetBadge text="недоступен" />
          </div>
        }
      >
        <Field invalid={taken() ? true : undefined}>
          <div class="flex items-center gap-2">
            <FieldLabel class="sr-only">
              Название пресета «{metadata().name}»
            </FieldLabel>
            <Input
              id={`preset-${metadata().id}-name`}
              class="fw-preset__name text-foreground -ml-1.5 min-w-0 flex-1 rounded-[0.375rem] border border-transparent bg-transparent px-1.5 py-1 font-semibold"
              value={name()}
              maxlength={60}
              onValueChange={setName}
              onKeyDown={event => {
                if (event.key === 'Enter' && renamed()) rename();
              }}
            />
            <Show when={dirty()}>
              <PresetBadge text="изменён" />
            </Show>
            <Show when={loaded() && !dirty()}>
              <PresetBadge text="открыт" />
            </Show>
          </div>
          <Show when={taken()}>
            <FieldError match class="fw-caption basis-full">
              {NAME_TAKEN_TEXT}
            </FieldError>
          </Show>
        </Field>
      </Show>
      <p class="fw-caption fw-preset__meta mb-1.5 flex flex-wrap gap-x-4 gap-y-1">
        <Show when={preset()}>
          {saved => (
            <>
              <span>{FILTER_COPY[saved().filterId].name}</span>
              <span>{formatHzShort(saved().tinnitusMatch.frequencyHz)}</span>
              <span>громкость {Math.round(saved().masterGain * 100)}%</span>
            </>
          )}
        </Show>
        <Show when={unavailable()}>
          {item => (
            <span>
              {UNAVAILABLE_REASONS[item().reason]}. Исходные данные сохранены.
            </span>
          )}
        </Show>
      </p>
      <div class="fw-button-row mt-2 flex flex-wrap gap-2">
        <Show when={preset() && loaded() && dirty()}>
          <PresetAction
            kind="update"
            disabled={
              otherFilter() || !props.snapshot.capabilities.canSavePreset
            }
          />
          <PresetAction kind="revert" />
          <Show when={otherFilter()}>
            <p class="fw-caption basis-full">
              Звук терапии сменился: сохраните настройку как новый пресет.
            </p>
          </Show>
        </Show>
        <Show when={preset() && !loaded()}>
          <PresetAction
            kind="load"
            disabled={!props.snapshot.capabilities.canLoadPreset}
          />
        </Show>
        <Show when={preset() && renamed()}>
          <Button type="button" size="sm" variant="outline" onClick={rename}>
            Переименовать
          </Button>
        </Show>
        <PresetAction kind="delete" />
      </div>
    </article>
  );
}
