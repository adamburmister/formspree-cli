# The Formspree port returns API bodies, not unwrapped values

With `--json`, most commands print the API response body exactly as Formspree sent it, and agents and scripts depend on that output. So each operation of the Formspree port returns the typed API body, for example `{ forms: [...] }`, and the caller reads the one key it needs. If the port unwrapped the value, each command must rebuild the JSON. The rebuilt JSON loses the top-level fields that the CLI does not declare, for example `next_steps` or new fields from the server.

## Considered Options

- Return the typed API body. We chose this option.
- Return the unwrapped value and the raw body together. The interface gets larger, and the in-memory adapter has to produce both.
- Return only the unwrapped value and build the JSON in each command. This option changes the `--json` output for agents.
