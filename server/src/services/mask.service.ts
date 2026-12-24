/** Stub: the tests come first. */
export const MASK = '[MASKED]';
export const COULD_NOT_MASK = '[could not be masked]';
export const maskText = (s: string): string => s;
export const mask = (value: unknown, _key?: string): unknown => value;
export const maskOrBlank = <T>(value: T): T => value;
