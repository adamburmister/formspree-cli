# Changelog

## 1.0.0

### Upgrading from 0.9

`formspree init`, `formspree forms add`, and `formspree deploy` still take every argument and option that they took in 0.9. `deploy` reads the same `formspree.json` and the same deploy key. These things are different:

- The CLI needs Node 22.18 or later in the Node 22 line, or Node 24.2 or later. Version 0.9 allowed Node 8 and later. When Node is older, npm prints a warning and installs the CLI anyway. An older Node is not supported.
- A build that runs `npx @formspree/cli deploy` gets 1.0.0. To stay on 0.9, give the version: `npx @formspree/cli@0.9.6 deploy`.
- The CLI refuses an option or a command that it does not know, and exits with 2. Version 0.9 ignored it.
- `deploy` exits with 4, not 1, when the deploy key is missing or rejected.
- `forms add` exits with 1, not 0, when the key already exists.
- `deploy` puts each `$NAME` value into the configuration as plain text. If a value relied on a quote or on a JSON escape, change the value.
- Piped output is plain text, with no banner and no version line. If a script reads the output, use `--json`.

### Changes

- `deploy --force` also sends `force` to the deployment API.
- Add the `login` (OAuth device flow), `logout`, and `whoami` commands.
- Require Node 22.18 or later in the Node 22 line, or Node 24.2 or later.
- Rewrite the CLI in TypeScript and publish it as ES modules, with every dependency on its current version.
- Show the Formspree banner at the top of `formspree login`, of the help, and of the questions that `projects create` and `forms create` ask. The help shows the banner when you ask for it with `--help`, `-h`, or `help`, and when you run `formspree`, `formspree forms`, `formspree projects`, or `formspree submissions` alone.
- Accept an account API key with `--key` or `FORMSPREE_API_KEY` in place of a login, for CI.
- Add `projects list`, `get`, `create`, and `rename`.
- Add `forms list`, `get`, `create`, `update`, `delete`, and `validate`.
- Add `--json` to those commands, and `--idempotency-key` to the two creates.
- `projects create` and `forms create` ask, in a terminal, for the values that you did not give.
- `forms create` prints an HTML snippet for the new form, and a link to more code examples.
- `forms create` and `projects create` show the new form or project in a note. The note says that it was created. It shows the ID in Formspree red, on a row of the details for a form and in the title for a project. Next steps are in a box wherever they appear, in errors too.
- `forms delete` with no form ID lists your forms to pick from, in a terminal.
- Show a form with its `form_…` ID and its HashID, each on a row of its own. Every command that takes a form takes either ID.
- Add `projects delete`. It deletes the project's forms first, once you agree in a terminal or pass `--yes --forms`, and with no project ID it lists your projects to pick from.
- Add `open`, which opens the dashboard, a form's or project's page, or the docs in your browser. `--url` prints the link instead.
- A command that needs a login and finds none offers to log in, in a terminal, then carries on.
- `deploy` puts each `$NAME` value from the environment into its string as it is. A quote in a value no longer changes the configuration, and a backslash is no longer read as a JSON escape.
- When a login lacks the access a command needs, the error says to log in again with `formspree login`.
- The box of next steps shows a step for you with its title, its detail, and its link. It shows a step for an agent as the CLI command that does it, for example `formspree projects list` after a project ID that is not valid.
- Logging in opens the link in your browser as well as printing it. `login --no-browser` only prints it.
- Refuse an option or command that the CLI does not know, instead of ignoring it.
- Add `--json` to `whoami`, `logout`, `init`, `deploy`, and `forms add`.
- Add `deploy --env-allow`, or `FORMSPREE_DEPLOY_ENV_ALLOW`, to limit which environment variables a `$NAME` in `formspree.json` can read. It takes exact names, or prefixes that end in `*`, for example `--env-allow 'FORMSPREE_*'`. A bare `*` is not a valid pattern. A prefix never allows the CLI's own `FORMSPREE_DEPLOY_KEY`, `FORMSPREE_API_KEY`, or `FORMSPREE_DEPLOY_ENV_ALLOW`: to read one, name it exactly. A `$NAME` that the list does not allow stops the deploy before any request, with the error `ENV_NOT_ALLOWED` and exit code 1. Without the flag or the variable, any variable can be read, as before.
- With `--json`, every failure prints JSON on stdout. The JSON is the API's error unchanged, or the CLI's own error in the same shape, with a stable `error.code` and the next steps to take.
- Exit with 2 for a command line that is not valid, 3 for not found, and 4 for a missing or refused login or key. Other failures still exit with 1.
- `forms add` exits with 1 when the key already exists. It used to print the error and exit with 0.
- Print JSON by default when an AI agent runs a command, detected from `AI_AGENT` or the agent's own variable. `--no-json` turns it off.
- For agents, which have no browser, `login --json` starts a login for someone else to approve. It prints the link and the code as JSON, and returns. `login --complete` finishes the login.
- Every command's `--help` ends with examples. Piped help is not wrapped, so each example stays on one line.
- A mistyped option, an unknown command, or a missing argument gets a short error. The error says what is wrong and what you probably meant, for example "Did you mean --email?". Before, it got the whole help of the command.
- Print plain text when the output is piped, with no banner, version line, or borders. The note about the server goes to stderr. `FORCE_COLOR=1` keeps the terminal's look.
- Commands that call the API write the note about the server (`FORMSPREE_API_URL`) to stderr in a terminal too, so stdout holds only the command's output.
- Check for updates in the background, at most once a day and only in a terminal, instead of before every command.
- Add `submissions list`, `get`, `delete`, and `export`. In a terminal, `list` shows a page at a time and asks before the next one.
- `forms get` asks, in a terminal, whether to show the submissions of the form. `--submissions` shows them without asking, and `--no-submissions` does not ask.
- Add `--after` and `--before` to `submissions list`, for the submissions of a date range. A time without an offset is in the time zone of your computer.
- `submissions list` prints the number of submissions in the list above the first page.

## 0.9.0

- Fix option parsing to support dashes (#6)

## 0.8.0

- Automatically install the shim package (if applicable).
- Accept a `--no-shim` argument to skip installing it.

## 0.7.0

- Add special error message for missing Mailchimp audience ID.

## 0.6.0

- Improve helpfulness of error messages.

## 0.5.0

- Add version check.
- Better error messages for missing secrets.
- Update `yargs`.

## 0.4.0

- Move `common-tags` to regular dependencies.

## 0.3.0

- Add `secrets {add|update|delete}` commands.
- Improve some failure states to include more help info.

## 0.2.0

- Add `init` and `forms add` commands.

## 0.1.0

- Initial release.
