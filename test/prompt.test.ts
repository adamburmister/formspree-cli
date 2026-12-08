import { afterEach, expect, it } from 'vite-plus/test';
import { canAsk } from '../src/prompt.ts';
import { setTTY, unsetTTY } from './helpers/clack.ts';

afterEach(unsetTTY);

it.each([
  ['asks in a terminal', true, {}, true],
  ['asks in a terminal with --no-json', true, { json: false }, true],
  ['does not ask in a terminal with --json', true, { json: true }, false],
  ['does not ask off a terminal', false, {}, false],
  ['does not ask off a terminal with --json', false, { json: true }, false],
])('%s', (_case, terminal, mode, asks) => {
  setTTY(terminal);

  expect(canAsk(mode)).toBe(asks);
});
