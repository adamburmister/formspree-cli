# Changelog

## 1.0.0

Version 1.0.0 is a rewrite of the CLI. It adds commands that manage your projects, forms, and submissions. People, scripts, and AI agents can use them. The commands of 0.9 are still here.

### Upgrading from 0.9

`formspree init`, `formspree forms add`, and `formspree deploy` still take every argument and option that they took in 0.9. `deploy` reads the same `formspree.json` and the same deploy key. These things are different:

- The CLI needs Node 22.18 or later in the Node 22 line, or Node 24.2 or later. Version 0.9 allowed Node 8 and later. If Node is older, npm prints a warning and installs the CLI anyway. An older Node is not supported.
- A build that runs `npx @formspree/cli deploy` gets 1.0.0. To stay on 0.9, give the version: `npx @formspree/cli@0.9.6 deploy`.
- The CLI refuses an option or a command that it does not know, and exits with 2. Version 0.9 ignored it.
- If the deploy key is missing or rejected, `deploy` exits with 4, not 1.
- If the key already exists, `forms add` exits with 1, not 0.
- `deploy` puts each `$NAME` value from the environment into the configuration as plain text. A quote in a value no longer changes the configuration, and a backslash is no longer a JSON escape. If a value relied on either one, change the value.
- Piped output is plain text, with no banner and no version line. If a script reads the output, use `--json`.

### Logins and API keys

- `formspree login` logs you in through your browser, with the OAuth device flow. It opens the link and prints it. `login --no-browser` only prints the link.
- `formspree whoami` lists your accounts and the scopes of your login or API key. If an API key is limited to one project or one form, `whoami` shows which one. `formspree logout` revokes the login.
- If a command needs a login and finds none, it offers to log in, in a terminal. Then the command continues.
- In CI and in scripts, give an account API key with `--key` or `FORMSPREE_API_KEY` in place of a login.
- If a login lacks the access that a command needs, the error tells you to log in again.

### Projects, forms, and submissions

- `projects list`, `get`, `create`, `rename`, and `delete`.
- `forms list`, `get`, `create`, `update`, `delete`, and `validate`.
- `submissions list`, `get`, and `delete`. `list` takes `--after` and `--before` for a date range. A time without an offset is in the time zone of your computer.
- On a plan without Full API Access, for example the Free and Personal plans, the submissions commands reach only the last 7 days. `submissions list` says so in a line after the number of submissions, with the link to the plans page. With `--json`, `max_history_days` gives the number of days, and `--all --json` has it too.
- `open` opens the dashboard, the page of a form or a project, or the docs in your browser. `open --url` prints the link.
- Every command that takes a form takes its `form_…` ID or its HashID. The details of a form show each one on a row of its own.
- `projects delete` deletes the forms of the project first. You must agree to that in a terminal, or pass `--yes --forms`.
- `forms create` prints an HTML snippet for the new form, and a link to more code examples.

### In a terminal

- `projects create` and `forms create` ask for the values that you did not give.
- `forms create` offers only the projects that your login or API key can use. If the login or key cannot create the form or the project at all, the two creates ask nothing, and the error of the API says why.
- A delete command with no ID lists what you can delete, and you pick from the list.
- `forms create` and `projects create` show the new form or project in a note, with its ID in Formspree red.
- `submissions list` prints the number of submissions. Then it shows one page at a time, and asks before the next page.
- `forms get` asks whether to show the submissions of the form. `--submissions` shows them without the question, and `--no-submissions` does not ask.
- Next steps are in a box, in errors too. Each step has a title, a detail, and a link.
- A mistyped option, an unknown command, or a missing argument gets a short error. The error says what is wrong and what you probably meant, for example "Did you mean --email?".
- The `--help` of every command ends with examples.
- The Formspree banner is at the top of the login, of the help, and of the questions that the two creates ask.

### Scripts and AI agents

- Every command takes `--json`. A failure also prints JSON on stdout. The JSON is the error of the API unchanged, or the error of the CLI in the same shape. It has a stable `error.code` and the next steps to take.
- If an AI agent runs a command, the CLI prints JSON by default. It detects the agent from `AI_AGENT` or from the variable of the agent itself. `--no-json` turns this off.
- An agent has no browser, so `login --json` starts a login for someone else to approve. It prints the link and the code as JSON, and returns. `login --complete` finishes the login.
- For an agent, a next step is the CLI command that does it. An example is `formspree projects list` after a project ID that is not valid.
- The exit code is 2 for a command line that is not valid, and 3 for not found. It is 4 for a missing or refused login or key. Other failures exit with 1.
- `projects create` and `forms create` take `--idempotency-key`, which makes a retry safe.
- Piped output is plain text, with no banner, version line, or borders, and piped help is not wrapped. `FORCE_COLOR=1` keeps the look of the terminal.
- The note about the server (`FORMSPREE_API_URL`) goes to stderr. Stdout holds only the output of the command.

### Deploy

- `deploy --force` also sends `force` to the deployment API.
- `deploy --env-allow`, or `FORMSPREE_DEPLOY_ENV_ALLOW`, limits which environment variables a `$NAME` in `formspree.json` can read. It takes exact names, or prefixes that end in `*`, but not a bare `*`. Without it, `deploy` can read any variable, as before.
- A prefix never allows the variables of the CLI itself, such as `FORMSPREE_DEPLOY_KEY`. To read one of them, name it exactly.
- If the list does not allow a `$NAME`, the deploy stops before any request, with the error `ENV_NOT_ALLOWED`.

### Other changes

- The CLI is written in TypeScript and published as ES modules. Every dependency is on its current version.
- The CLI looks for a later version in the background, at most once a day and only in a terminal. Version 0.9 looked before every command.

## 0.9.1 to 0.9.6

- Use formspree.io as the default endpoint of `deploy`.
- Update `@formspree/deploy` and the other dependencies.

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
