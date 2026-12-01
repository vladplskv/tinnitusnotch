import { Label, type LabelProps } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import {
  Slider as SliderPrimitive,
  SliderControl as SliderControlPrimitive,
  SliderIndicator as SliderIndicatorPrimitive,
  SliderThumb as SliderThumbPrimitive,
  SliderTrack as SliderTrackPrimitive,
  SliderValue as SliderValuePrimitive,
} from '@ui-sdk/solid/slider';
import { omit, type ComponentProps } from 'solid-js';

type SliderProps<Value extends number | number[] = number | number[]> = Omit<
  ComponentProps<typeof SliderPrimitive<Value>>,
  'class'
> & {
  class?: string | undefined;
};

function Slider<Value extends number | number[] = number | number[]>(
  props: SliderProps<Value>,
) {
  const others = omit(props, 'class');
  return (
    <SliderPrimitive
      class={cn(
        'relative flex w-full touch-none flex-col items-center select-none data-disabled:opacity-50',
        props.class,
      )}
      {...others}
    />
  );
}

type SliderControlProps = Omit<
  ComponentProps<typeof SliderControlPrimitive>,
  'class'
> & {
  class?: string | undefined;
};

function SliderControl(props: SliderControlProps) {
  const others = omit(props, 'class');
  return (
    <SliderControlPrimitive
      class={cn('flex h-5 w-full items-center', props.class)}
      {...others}
    />
  );
}

type SliderTrackProps = Omit<
  ComponentProps<typeof SliderTrackPrimitive>,
  'class'
> & {
  class?: string | undefined;
};

function SliderTrack(props: SliderTrackProps) {
  const others = omit(props, 'class');
  return (
    <SliderTrackPrimitive
      class={cn(
        'bg-secondary relative h-2 w-full grow rounded-full',
        props.class,
      )}
      {...others}
    />
  );
}

type SliderIndicatorProps = Omit<
  ComponentProps<typeof SliderIndicatorPrimitive>,
  'class'
> & {
  class?: string | undefined;
};

function SliderIndicator(props: SliderIndicatorProps) {
  const others = omit(props, 'class');
  return (
    <SliderIndicatorPrimitive
      class={cn('bg-primary absolute h-full rounded-full', props.class)}
      {...others}
    />
  );
}

type SliderThumbProps = Omit<
  ComponentProps<typeof SliderThumbPrimitive>,
  'class'
> & {
  class?: string | undefined;
};

function SliderThumb(props: SliderThumbProps) {
  const others = omit(props, 'class');
  return (
    <SliderThumbPrimitive
      class={cn(
        'border-primary bg-background ring-offset-background has-[:focus-visible]:ring-ring block size-5 rounded-full border-2 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-offset-2 data-disabled:pointer-events-none data-disabled:opacity-50',
        props.class,
      )}
      {...others}
    />
  );
}

function SliderLabel(props: LabelProps) {
  return <Label {...props} />;
}

type SliderValueProps = Omit<
  ComponentProps<typeof SliderValuePrimitive>,
  'class'
> & {
  class?: string | undefined;
};

function SliderValue(props: SliderValueProps) {
  const others = omit(props, 'class');
  return (
    <SliderValuePrimitive
      class={cn('text-sm leading-none font-medium', props.class)}
      {...others}
    />
  );
}

export {
  Slider,
  SliderControl,
  SliderTrack,
  SliderIndicator,
  SliderIndicator as SliderFill,
  SliderThumb,
  SliderLabel,
  SliderValue,
};
