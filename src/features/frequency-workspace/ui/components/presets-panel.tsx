import type {
  TherapyFilterId,
  WorkspaceIntent,
  WorkspacePresetEntry,
} from '../../index';
import { isTherapyPresetNameTaken } from '../../model/preset';
import { FILTER_COPY, formatHzShort } from '../format';
import { Button } from '@/components/ui/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@ui-sdk/solid/field';
import { Input } from '@ui-sdk/solid/input';
import { For, Show, createEffect, createMemo, createSignal } from 'solid-js';

type AvailablePreset = Extract<
  WorkspacePresetEntry,
  { kind: 'available' }
>['preset'];

const availablePresets = (entries: readonly WorkspacePresetEntry[]) =>
  entries.flatMap(entry => (entry.kind === 'available' ? [entry.preset] : []));

function keyedPresetEntries(entries: readonly WorkspacePresetEntry[]) {
  const counts = new Map<string, number>();
  const keys: string[] = [];
  const byKey = new Map<string, WorkspacePresetEntry>();
  for (const entry of entries) {
    const id = entry.kind === 'available' ? entry.preset.id : entry.id;
    const base = JSON.stringify([entry.kind, id]);
    const seen = counts.get(base) ?? 0;
    counts.set(base, seen + 1);
    const key = JSON.stringify([entry.kind, id, seen]);
    keys.push(key);
    byKey.set(key, entry);
  }
  return { keys, byKey };
}

const NAME_TAKEN_TEXT = 'Пресет с таким названием уже есть.';

interface PresetCreateFormProps {
  readonly id: string;
  readonly presets: readonly WorkspacePresetEntry[];
  readonly canSave: boolean;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}

export function PresetCreateForm(props: PresetCreateFormProps) {
  const [name, setName] = createSignal('');
  const taken = () =>
    isTherapyPresetNameTaken(name(), availablePresets(props.presets));

  const save = () => {
    const presetName = name().trim();
    if (!presetName || !props.canSave || taken()) return;
    props.dispatch({ type: 'create-preset', name: presetName });
    setName('');
  };

  return (
    <form
      class="fw-preset-create"
      onSubmit={event => {
        event.preventDefault();
        save();
      }}
    >
      <Field invalid={taken() ? true : undefined}>
        <FieldLabel class="fw-label">Название нового пресета</FieldLabel>
        <div class="fw-preset-create__row">
          <Input
            id={props.id}
            class="fw-input"
            type="text"
            maxlength={60}
            placeholder="Например, «Вечер, правое ухо»"
            value={name()}
            onValueChange={setName}
          />
          <Button
            type="submit"
            variant="outline"
            disabled={!props.canSave || !name().trim() || taken()}
          >
            Сохранить пресет
          </Button>
        </div>
        <Show when={taken()}>
          <FieldError match class="fw-help">
            {NAME_TAKEN_TEXT}
          </FieldError>
        </Show>
        <Show when={!props.canSave}>
          <FieldDescription class="fw-help">
            Сохранить можно, когда выбранный звук готов к запуску и локальное
            хранилище доступно.
          </FieldDescription>
        </Show>
      </Field>
    </form>
  );
}

interface PresetListProps {
  readonly presets: readonly WorkspacePresetEntry[];
  readonly dirtyPresetId: string | null;
  readonly loadedPresetId: string | null;
  readonly selectedFilterId: TherapyFilterId;
  readonly canSave: boolean;
  readonly canLoad: boolean;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}

export function PresetList(props: PresetListProps) {
  const keyed = createMemo(() => keyedPresetEntries(props.presets));
  const rowKeys = createMemo(() => keyed().keys);

  return (
    <Show
      when={props.presets.length > 0}
      fallback={
        <p class="fw-empty">
          Пресетов пока нет. Настройте звук и сохраните его здесь, чтобы в
          следующий раз начать в одно нажатие.
        </p>
      }
    >
      <ul class="fw-preset-list">
        <For each={rowKeys()}>
          {key => {
            const entry = () => keyed().byKey.get(key);
            const available = () => {
              const current = entry();
              return current?.kind === 'available' ? current.preset : null;
            };
            return (
              <li>
                <Show
                  when={available() !== null}
                  fallback={
                    <Show when={entry()}>
                      {unavailable => (
                        <UnavailablePresetCard
                          entry={unavailable()}
                          dispatch={props.dispatch}
                        />
                      )}
                    </Show>
                  }
                >
                  <PresetCard
                    preset={available()!}
                    presets={availablePresets(props.presets)}
                    dirty={props.dirtyPresetId === available()!.id}
                    loaded={props.loadedPresetId === available()!.id}
                    canSave={
                      props.canSave &&
                      available()!.filterId === props.selectedFilterId
                    }
                    otherFilter={
                      available()!.filterId !== props.selectedFilterId
                    }
                    canLoad={props.canLoad}
                    dispatch={props.dispatch}
                  />
                </Show>
              </li>
            );
          }}
        </For>
      </ul>
    </Show>
  );
}

interface PresetCardProps {
  readonly preset: AvailablePreset;
  readonly presets: readonly AvailablePreset[];
  readonly dirty: boolean;
  readonly loaded: boolean;
  readonly canSave: boolean;
  readonly otherFilter: boolean;
  readonly canLoad: boolean;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}

function PresetCard(props: PresetCardProps) {
  const [name, setName] = createSignal(props.preset.name);
  let syncedName = props.preset.name;

  createEffect(
    () => props.preset.name,
    savedName => {
      if (savedName !== syncedName) {
        syncedName = savedName;
        setName(savedName);
      }
    },
  );

  const taken = () =>
    isTherapyPresetNameTaken(name(), props.presets, props.preset.id);
  const renamed = () =>
    name().trim() !== '' && name().trim() !== props.preset.name && !taken();

  return (
    <article class="fw-preset" data-loaded={props.loaded ? 'true' : undefined}>
      <Field invalid={taken() ? true : undefined}>
        <div class="fw-preset__heading">
          <FieldLabel class="sr-only">
            Название пресета «{props.preset.name}»
          </FieldLabel>
          <Input
            id={`preset-${props.preset.id}-name`}
            class="fw-preset__name"
            value={name()}
            maxlength={60}
            onValueChange={setName}
            onKeyDown={event => {
              if (event.key === 'Enter' && renamed()) {
                props.dispatch({
                  type: 'rename-preset',
                  id: props.preset.id,
                  name: name().trim(),
                });
              }
            }}
          />
          <Show when={props.dirty}>
            <span class="fw-badge fw-badge--todo">изменён</span>
          </Show>
          <Show when={props.loaded && !props.dirty}>
            <span class="fw-badge fw-badge--done">открыт</span>
          </Show>
        </div>
        <Show when={taken()}>
          <FieldError match class="fw-preset__note">
            {NAME_TAKEN_TEXT}
          </FieldError>
        </Show>
      </Field>
      <p class="fw-preset__meta">
        <span>{FILTER_COPY[props.preset.filterId].name}</span>
        <span>{formatHzShort(props.preset.tinnitusMatch.frequencyHz)}</span>
        <span>громкость {Math.round(props.preset.masterGain * 100)}%</span>
      </p>
      <div class="fw-button-row">
        <Show
          when={!props.loaded}
          fallback={
            <Show when={props.dirty}>
              <Button
                type="button"
                size="sm"
                disabled={!props.canSave}
                onClick={() =>
                  props.dispatch({ type: 'update-preset', id: props.preset.id })
                }
              >
                Сохранить изменения
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() =>
                  props.dispatch({ type: 'revert-preset', id: props.preset.id })
                }
              >
                Вернуть как было
              </Button>
              <Show when={props.otherFilter}>
                <p class="fw-preset__note">
                  Звук терапии сменился: сохраните настройку как новый пресет.
                </p>
              </Show>
            </Show>
          }
        >
          <Button
            type="button"
            size="sm"
            disabled={!props.canLoad}
            onClick={() =>
              props.dispatch({ type: 'load-preset', id: props.preset.id })
            }
          >
            Открыть
          </Button>
        </Show>
        <Show when={renamed()}>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() =>
              props.dispatch({
                type: 'rename-preset',
                id: props.preset.id,
                name: name().trim(),
              })
            }
          >
            Переименовать
          </Button>
        </Show>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          class="fw-danger-text"
          onClick={() =>
            props.dispatch({ type: 'delete-preset', id: props.preset.id })
          }
        >
          Удалить
        </Button>
      </div>
    </article>
  );
}

function UnavailablePresetCard(props: {
  readonly entry: WorkspacePresetEntry;
  readonly dispatch: (intent: WorkspaceIntent) => void;
}) {
  const unavailable = () =>
    props.entry.kind === 'unavailable' ? props.entry : null;
  const reason = () => {
    const entry = unavailable();
    if (!entry) return '';
    return {
      'unknown-filter': 'Этот звук не поддерживается текущей версией',
      'newer-version': 'Создан более новой версией приложения',
      'invalid-data': 'Данные пресета повреждены',
    }[entry.reason];
  };

  return (
    <Show when={unavailable()}>
      {entry => (
        <article class="fw-preset fw-preset--unavailable" aria-disabled="true">
          <div class="fw-preset__heading">
            <strong class="fw-preset__title">{entry().name}</strong>
            <span class="fw-badge fw-badge--todo">недоступен</span>
          </div>
          <p class="fw-preset__meta">
            <span>{reason()}. Исходные данные сохранены.</span>
          </p>
          <div class="fw-button-row">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              class="fw-danger-text"
              onClick={() => {
                props.dispatch({ type: 'delete-preset', id: entry().id });
              }}
            >
              Удалить
            </Button>
          </div>
        </article>
      )}
    </Show>
  );
}
