import { cn } from '@/lib/utils';
import { Label as LabelPrimitive } from '@ui-sdk/solid/label';
import { omit, type ComponentProps } from 'solid-js';

type LabelPrimitiveProps = ComponentProps<typeof LabelPrimitive>;

export type LabelProps = Omit<LabelPrimitiveProps, 'class'> & {
  class?: string | undefined;
};

export function Label(props: LabelProps) {
  const others = omit(props, 'class');

  return (
    <LabelPrimitive
      class={cn(
        'text-sm leading-none font-medium peer-disabled:cursor-not-allowed peer-disabled:opacity-70',
        props.class,
      )}
      {...others}
    />
  );
}
