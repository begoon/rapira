/** What this copy of the playground was built from. `scripts/web-build.ts` puts the values in. */

import type { Lang } from './strings.ts';

declare const BUILD_VERSION: string | undefined;
declare const BUILD_TIME: string | undefined;

/** Interpreter version, from package.json. */
export const version = typeof BUILD_VERSION === 'string' ? BUILD_VERSION : '';
/** When the playground was built, ISO 8601 in UTC. */
export const builtAt = typeof BUILD_TIME === 'string' ? BUILD_TIME : '';

/** Date, hours and minutes in the reader's time zone, unless another is given. */
export function formatBuildTime(iso: string, lang: Lang, timeZone?: string): string {
  return new Intl.DateTimeFormat(lang === 'en' ? 'en-GB' : 'ru-RU', {
    day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone,
  }).format(new Date(iso));
}
