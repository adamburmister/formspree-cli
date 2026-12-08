const OFF = new Set(['', '0', 'false']);

/**
 * Whether output to a stream is dressed for a terminal: the banner, and
 * the borders of notes and boxes. Piped to a file or another program it's
 * plain text, so there's nothing to strip out and less to read.
 *
 * FORCE_COLOR asks for the terminal's look where there's no terminal, as
 * it does for colors. A terminal that reports 0 columns, such as a
 * pseudo-terminal opened without a size, has no room for a border.
 */
export const styled = (
  stream: { isTTY?: boolean; columns?: number } = process.stdout,
): boolean => {
  if (stream.columns === 0) return false;
  const forced = process.env.FORCE_COLOR;
  return (
    Boolean(stream.isTTY) ||
    (forced !== undefined && !OFF.has(forced.toLowerCase()))
  );
};
