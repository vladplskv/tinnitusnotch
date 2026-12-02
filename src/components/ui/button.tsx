import { Button as ButtonPrimitive } from '@ui-sdk/solid/button';
import { omit, type ComponentProps } from 'solid-js';

type ButtonProps = ComponentProps<typeof ButtonPrimitive> & {
  variant?: 'default' | 'destructive' | 'outline' | 'ghost';
  size?: 'default' | 'sm';
};

export function Button(props: ButtonProps) {
  return (
    <ButtonPrimitive
      {...omit(props, 'variant', 'size')}
      data-fw-button={props.variant ?? 'default'}
      data-fw-button-size={props.size ?? 'default'}
    />
  );
}
