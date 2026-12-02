/** A discriminated intent for every action sharing the same payload. */
export type Intent<Type extends string, Payload = unknown> = {
  [Action in Type]: Readonly<{ type: Action } & Payload>;
}[Type];
