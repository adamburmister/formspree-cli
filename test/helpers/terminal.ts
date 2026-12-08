import { vi } from 'vite-plus/test';
import * as terminal from '../../src/terminal.ts';

/**
 * Lays output out as it is with no terminal: a box or a note as plain
 * lines through console.log and console.error, where the spies read them.
 * vitest.config.ts sets FORCE_COLOR for the colors, which would otherwise
 * draw them as a terminal does. A stream that reports a terminal still gets
 * the terminal's layout. Mocks restored after each test undo it.
 */
export const plainLayout = (): void => {
  vi.spyOn(terminal, 'styled').mockImplementation((stream = process.stdout) =>
    Boolean(stream.isTTY),
  );
};
