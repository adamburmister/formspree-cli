# Formspree CLI user guide

The Formspree CLI lets you manage your Formspree forms from a terminal. You can create forms and read the submissions that people send.

This guide is for people who use the CLI. If you want to change the code of the CLI, read the Development section of the [README](../README.md).

## Contents

- [Main ideas](#main-ideas)
- [Install the CLI](#install-the-cli)
- [Create your first form](#create-your-first-form)
- [Get help in the terminal](#get-help-in-the-terminal)
- [Log in and log out](#log-in-and-log-out)
- [Work with projects](#work-with-projects)
- [Work with forms](#work-with-forms)
- [Work with submissions](#work-with-submissions)
- [Open the dashboard](#open-the-dashboard)
- [Keep your forms in a file](#keep-your-forms-in-a-file)
- [Use the CLI in scripts and CI](#use-the-cli-in-scripts-and-ci)
- [Fix common problems](#fix-common-problems)
- [Command list](#command-list)
- [Environment variables](#environment-variables)

## Main ideas

Formspree receives the data that people enter in the forms on your website. You do not need a server of your own. This guide uses these words:

| Word       | Meaning                                                                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------- |
| Account    | A Formspree account. One login can have access to more than one account. An account ID starts with `acct_`. |
| Project    | A group of forms, usually for one website. A project ID starts with `proj_`.                                |
| Form       | One form on your website, for example a contact form. A form ID starts with `form_`.                        |
| Endpoint   | The URL that receives the data of a form, for example `https://formspree.io/f/xyzabcde`.                    |
| HashID     | The short code at the end of the endpoint, for example `xyzabcde`.                                          |
| Submission | The data that one person sent through a form. A submission ID starts with `sub_`.                           |
| Action     | What Formspree does with each submission. It can send an email, call a webhook, or send the data to an app. |
| Dashboard  | The Formspree website where you manage your account in a browser.                                           |

A form has two IDs, the form ID and the HashID. Every command that takes a form accepts either one. Use the endpoint, which contains the HashID, in the HTML of your website.

## Install the CLI

You need these items before you start:

- A Formspree account. You can create one at [formspree.io](https://formspree.io).
- Node.js, the program that runs the CLI. Use version 22.18 or later in the Node 22 line, or version 24.2 or later.
- npm, the installer that comes with Node.js.

Run this command to install the CLI:

```bash
npm i -g @formspree/cli
```

The install adds the `formspree` command to your terminal. Run this command to make sure that the install worked:

```bash
formspree --version
```

The command prints the version number of the CLI.

To update the CLI later, run this command:

```bash
npm i -g @formspree/cli@latest
```

In a terminal, the CLI tells you when a later version is available.

## Create your first form

This procedure creates a contact form and reads its first submission.

1. Log in:

   ```bash
   formspree login
   ```

   The CLI prints a link and a code, and opens the link in your browser.

2. In the browser, make sure that the code is the same as the code in your terminal. Then approve the login.

3. Create a form. Replace `you@example.com` with your email address:

   ```bash
   formspree forms create "Contact" --email you@example.com
   ```

   The command prints the endpoint of the form and an HTML snippet. It also prints the steps that remain, for example to verify your email address.

4. Do the steps that the command printed.

5. Paste the HTML snippet into a page of your website.

6. Open the page in a browser and send a test message through the form.

7. Read the submission. Replace `<form-id>` with the ID or the HashID of your form:

   ```bash
   formspree submissions list <form-id>
   ```

If you do not know the ID of the form, run `formspree forms list`.

## Get help in the terminal

Every command has a help page. Add `--help` to a command to see its options and some examples:

```bash
formspree --help
formspree forms --help
formspree forms create --help
```

If you mistype a command or an option, the CLI does not run the command. It tells you what is wrong and names the command or option that you probably meant.

## Log in and log out

Most commands need to know who you are. You can log in through your browser, or you can give an API key.

### Log in through your browser

Run this command:

```bash
formspree login
```

The CLI prints a link and a code, and opens the link in your browser. Make sure that the code in the browser is the same as the code in your terminal. Then approve the login.

Sometimes the CLI cannot open a browser, for example when you connect to another computer with SSH. The CLI then prints only the link. Open the link yourself in any browser. To get this behavior on your own computer, run `formspree login --no-browser`.

You do not have to log in first. If a command needs a login and finds none, it offers to log in now. If you say yes, the command continues after you log in.

The CLI stores the login in the file `~/.config/formspree/credentials.json`. The login stays valid between commands, so you log in only one time for each computer. If a command tells you that the login expired or was revoked, run `formspree login` again.

### See who you are logged in as

Run this command:

```bash
formspree whoami
```

The command lists the accounts that your login or API key can use, with the ID of each account. Below the accounts, it shows the scopes of the login or key. A scope is a permission, for example `projects:write`. If an API key is limited to one project or one form, the command shows the ID of that project or form.

With `--json`, the output has a `credential` object. The object holds `kind` (`login` or `api_key`), `scopes`, `project_id`, and `form_id`.

### Log out

Run this command:

```bash
formspree logout
```

The command cancels the login at Formspree and removes it from your computer.

### Use an API key

An API key is a secret text that identifies your account without a browser. An account API key starts with `fsk_`. Use an API key where nobody can approve a login, for example in a script. You create an API key in the dashboard.

Give the key with the `--key` option, or `-k` for short:

```bash
formspree forms list --key <your-api-key>
```

You can also put the key in the `FORMSPREE_API_KEY` environment variable. An environment variable is a named value that your terminal gives to the programs that it runs:

```bash
export FORMSPREE_API_KEY=<your-api-key>
formspree forms list
```

If you give a key, the CLI uses the key and ignores the stored login.

Keep your API key secret. If you put the key on the command line, your terminal can save it in its history. The environment variable is safer.

If Formspree rejects the key, correct or replace the key. A new login does not fix a bad key.

## Work with projects

A project holds the forms of one website.

### List your projects

```bash
formspree projects list
```

If you can use more than one account, add `--account <account-id>` to see the projects of one account.

### Create a project

```bash
formspree projects create "Marketing site"
```

If you do not give a name, the command asks for one. If you can use more than one account, the command asks which account to use. To answer that question on the command line, add `--account <account-id>`.

### Show a project

```bash
formspree projects get <project-id>
```

### Rename a project

```bash
formspree projects rename <project-id> "Docs site"
```

### Delete a project

```bash
formspree projects delete <project-id>
```

The command asks before it deletes. If you do not give a project ID, the command lists your projects so that you can pick one.

Formspree deletes a project only when it has no forms. If the project has forms, the command names the forms and asks if it can delete them too.

You cannot undo a delete. When you delete a project, these items are deleted too:

- The forms of the project and their submissions.
- The email templates of the project.
- The deployment history of the project.
- The API keys that are limited to the project.

After the forms are deleted, Formspree needs a short time before it can delete the project. The command waits up to 30 seconds. If the command stops before the project is deleted, run it again. Nothing is lost.

## Work with forms

### List your forms

```bash
formspree forms list
```

The list shows the name, the form ID, the project, and the endpoint of each form. To see the forms of one project, add `--project <project-id>`.

### Create a form

The shortest command is this one:

```bash
formspree forms create
```

The command asks for each value that it needs. Use these keys to answer:

- Use the arrow keys to move through a list.
- Press Space to select an app in the list of apps.
- Press Enter to accept your answer, or to skip an optional question.
- Press Ctrl+C to stop. The command then creates nothing.

You can also give the values as options. The command then asks no questions:

```bash
formspree forms create "Contact" --email you@example.com
```

These options set what the form does:

| Option              | Effect                                                                                                          |
| ------------------- | --------------------------------------------------------------------------------------------------------------- |
| `--email <address>` | Sends each submission to this email address. Repeat the option for more addresses.                              |
| `--webhook <url>`   | Sends each submission to this URL with an HTTP POST request.                                                    |
| `--app <name>`      | Sends each submission to this app, for example `slack`. Repeat the option for more apps.                        |
| `--redirect <url>`  | Sends people to this page after they submit the form.                                                           |
| `--recaptcha`       | Turns on reCAPTCHA, a test that blocks spam robots. `--no-recaptcha` turns it off.                              |
| `--form-key <key>`  | Gives the form a key, a short name of your own. The path `/p/<project_id>/f/<key>` then also leads to the form. |

After you add an app, you connect it to your account in the dashboard. The command prints a link for this step.

These options set where the form goes:

| Option                   | Effect                                                                                            |
| ------------------------ | ------------------------------------------------------------------------------------------------- |
| `--project <project-id>` | Puts the form into this project.                                                                  |
| `--project-name <name>`  | Puts the form into the project with this name. If the project does not exist, the CLI creates it. |
| `--account <account-id>` | Uses this account. You need this option only if you can use more than one account.                |

If you give none of these options and do not pick a project, the form goes into the project "Default Project".

An API key can be limited to one project. With such a key, the command offers only that project. Where nobody can answer, give the project with `--project <project-id>`. Such a key cannot use `--project-name`, and it cannot create a project.

If you give only a name or an option that sets where the form goes, the command still asks the other questions. To stop all questions, add `--no-interactive`.

When the command finishes, it prints these items:

- The endpoint, the form ID, and the HashID of the form.
- An HTML snippet that you can paste into your website.
- A link to more code examples in the dashboard.
- The steps that remain, for example to verify an email address or to connect an app.

### Create a form from a file

Options cannot set field rules. A field rule says what a field must contain, for example that the email field is required. To set field rules, write the form in a JSON file:

```json
{
  "name": "Contact",
  "fields": {
    "email": { "type": "email", "required": true },
    "message": { "required": true, "maxlength": 2000 }
  },
  "actions": [{ "type": "email", "to": "you@example.com" }]
}
```

Then give the file with `--from`:

```bash
formspree forms create --from contact.json
```

A field rule can use these properties:

| Property                 | Meaning                                                                                |
| ------------------------ | -------------------------------------------------------------------------------------- |
| `required`               | If `true`, the field must have a value.                                                |
| `type`                   | The type of the value: `text`, `email`, `numeric`, `datetime-local`, `url`, or `file`. |
| `min`, `max`             | The smallest and the largest value.                                                    |
| `minlength`, `maxlength` | The smallest and the largest number of characters.                                     |
| `accept`                 | A list of the file types that a file field accepts.                                    |

To send the JSON from another program, use `--stdin` in place of `--from`:

```bash
cat contact.json | formspree forms create --stdin
```

If an option and the file set the same value, the option wins.

### Show a form

```bash
formspree forms get <form-id>
```

The command shows the endpoint, the form ID, the HashID, the project, the field rules, and the actions of the form. Then it asks if you want to see the submissions. Add `--submissions` to see them without the question, or `--no-submissions` to skip the question.

### Change a form

```bash
formspree forms update <form-id> --webhook https://example.com/hook
```

`forms update` accepts the same options as `forms create` that set what the form does. It also accepts `--name <new-name>`, `--from`, and `--stdin`.

The command changes only the values that you give. These rules apply:

- A field that you name replaces the field with the same name.
- An action that you give replaces the action of the same type.
- All other fields and actions stay as they are.

`forms update` cannot remove a field or an action. Use the dashboard to remove one.

### Delete a form

```bash
formspree forms delete <form-id>
```

The command asks before it deletes. If you do not give a form ID, the command lists your forms so that you can pick one.

You cannot undo a delete. When you delete a form, its submissions are deleted too. If you need the submissions, save them first with `formspree submissions list <form-id> --all --json`. On a plan without Full API Access, that command saves only the submissions of the last 7 days. See [The history limit of a plan](#the-history-limit-of-a-plan).

### Test a submission

`forms validate` tests data against the field rules of a form. It does not send or store a submission, and it does not need a login:

```bash
formspree forms validate <form-id> email=ada@example.com message=Hello
```

Give each field as a `name=value` pair. If a value contains a space, put the pair in quotation marks, for example `"message=Hello there"`. You can also give the data as a JSON file with `--from`.

The command tells you if the data is valid. If the data is not valid, the command names each field that has a problem.

## Work with submissions

### List the submissions of a form

```bash
formspree submissions list <form-id>
```

The list shows the newest submissions first, 20 on each page. The first line gives the number of submissions. After each page, the command asks if you want to see the next page.

On a plan without Full API Access, the list holds only the submissions of the last 7 days. See [The history limit of a plan](#the-history-limit-of-a-plan).

These options change the list:

| Option            | Effect                                                           |
| ----------------- | ---------------------------------------------------------------- |
| `--limit <n>`     | Sets the number of submissions on each page. The maximum is 100. |
| `--all`           | Shows every submission and does not ask between pages.           |
| `--no-content`    | Shows only the ID and the time of each submission.               |
| `--after <time>`  | Shows only the submissions that arrived at this time or later.   |
| `--before <time>` | Shows only the submissions that arrived before this time.        |
| `--cursor <code>` | Shows the page that follows an earlier page.                     |

### List the submissions of a date range

Use `--after` and `--before` together to see the submissions of a date range:

```bash
formspree submissions list <form-id> --after 2026-12-01 --before 2026-12-08
```

This command shows the submissions of the first seven days of December 2026. These rules apply to the two options:

- A value is a date, for example `2026-12-01`, or a date and a time, for example `2026-12-01T09:00`.
- A date without a time means the start of that day.
- A value is in the time zone of your computer. To use a different time zone, add `Z` for UTC or an offset, for example `2026-12-01T09:00+01:00`.
- A submission that arrived at exactly the `--after` time is in the list.
- A submission that arrived at exactly the `--before` time is not in the list.

### Show one submission

```bash
formspree submissions get <submission-id>
```

A submission ID is unique across Formspree, so you do not give the form.

### Delete a submission

```bash
formspree submissions delete <submission-id>
```

The command asks before it deletes. You cannot undo a delete.

If you do not give a submission ID, the command asks which form you mean. Then it lists the newest submissions of that form so that you can pick one. To skip the question about the form, add `--form <form-id>`.

### The history limit of a plan

On a plan without Full API Access, the CLI reaches only the submissions of the last 7 days. The Free and Personal plans are examples. A plan with Full API Access reaches the full history. The plan of the account that owns the form sets the limit.

If the limit applies, `submissions list` says so in the line after the number of submissions:

```text
> 3 submissions
> On this plan, the list reaches only the last 7 days. The full history needs an upgrade: https://formspree.io/plans
```

These rules apply to a plan that has the limit:

- The number of submissions counts only the last 7 days.
- If the last 7 days hold no submissions, the list says `No submissions in the last 7 days`. The form can have older submissions.
- `submissions get` and `submissions delete` refuse a submission that is older than 7 days.
- `submissions list` refuses an `--after` or `--before` time that is more than 8 days old. The API allows one more day because the 7 days end at the time of each request.
- Each refusal is an error that names the limit and gives the link to upgrade.
- The dashboard has a different limit, so it can show submissions that the CLI does not reach.

## Open the dashboard

`formspree open` opens a page of the dashboard in your browser:

```bash
formspree open               # the dashboard
formspree open <form-id>     # the page of a form
formspree open <project-id>  # the page of a project
formspree open docs          # the Formspree help site
```

The command also prints the link. To print the link and open nothing, add `--url`. If no browser is available, for example over SSH, the command prints only the link.

## Keep your forms in a file

You can describe the forms of a website in a file with the name `formspree.json`. You keep the file with the code of the website, and you send it to Formspree with one command. This method is useful when a team changes forms through code review.

The commands in this section work on the file. They are separate from the `forms create` and `forms update` commands, which change forms on Formspree directly.

### Create the file

Run this command in the folder of your website:

```bash
formspree init
```

The command creates an empty `formspree.json`. If the file already exists, the command does not change it.

### Add a form to the file

```bash
formspree forms add contact "Contact form"
```

The first value is the key of the form, a short name without spaces. The second value is the name that people see. The command writes this content to the file:

```json
{
  "forms": {
    "contact": {
      "name": "Contact form"
    }
  }
}
```

To add field rules and actions, edit the file in a text editor. The [Formspree help site](https://help.formspree.io) describes what the file can contain.

### Deploy the file

To deploy is to send the file to Formspree. Formspree then sets up the forms that the file describes.

A deploy needs a deploy key. A deploy key is a secret text that belongs to one project. You find it under Settings in the dashboard. A deploy does not use your login or an API key.

Give the deploy key with the `--key` option, or `-k` for short:

```bash
formspree deploy -k <deploy-key>
```

You can also put the deploy key in the `FORMSPREE_DEPLOY_KEY` environment variable. Then run the command without the option:

```bash
formspree deploy
```

If the deploy succeeds, the command prints the ID of the deployment and the log of the deployment. If Formspree finds a problem in the file, the command lists each problem.

If the file has a different name or folder, add `--file <path>`.

### Keep secrets out of the file

Some actions need a secret, for example the API key of an email service. Do not write the secret in `formspree.json`, because people who can read your code can then read the secret.

Write the name of an environment variable in its place, with a `$` sign before the name:

```json
{
  "forms": {
    "contact": {
      "name": "Contact form",
      "actions": [{ "type": "mailchimp", "apiKey": "$MAILCHIMP_API_KEY" }]
    }
  }
}
```

When you deploy, the CLI replaces `$MAILCHIMP_API_KEY` with the value of that environment variable. If the variable is not set, the deploy stops and names the variable.

The CLI stops a deploy if one of these properties holds a secret that is written in the file: `apiKey`, `apiSecret`, `secretKey`, or `apiToken`.

The CLI also reads a file with the name `.env` in the folder where you run the command. Each line of the file sets one variable, for example `FORMSPREE_DEPLOY_KEY=<deploy-key>`. Do not add the `.env` file to version control.

### Limit the variables that the file can read

By default, a `$NAME` in the file can read any environment variable. In CI (continuous integration, a service that builds your code automatically), other secrets are often set. To limit the variables that the file can read, add `--env-allow`:

```bash
formspree deploy --env-allow 'MAILCHIMP_API_KEY,SITE_*'
```

The value is a list of names with commas between them. A name that ends in `*` allows every variable that starts with that text. If the file names a variable that is not in the list, the deploy stops.

A name that ends in `*` never allows `FORMSPREE_DEPLOY_KEY`, `FORMSPREE_API_KEY`, or `FORMSPREE_DEPLOY_ENV_ALLOW`. To let the file read one of them, give its full name in the list.

You can also set the list in the `FORMSPREE_DEPLOY_ENV_ALLOW` environment variable.

## Use the CLI in scripts and CI

A script cannot answer questions or approve a login in a browser. Follow these rules when a script runs the CLI:

- Set an API key in `FORMSPREE_API_KEY`. For `formspree deploy`, set a deploy key in `FORMSPREE_DEPLOY_KEY`.
- Add `--yes` to a delete command, because nobody can answer its question.
- Add `--json` to get the result as JSON. JSON is a text format that programs can read.

For example, this command prints all your forms as JSON:

```bash
formspree forms list --json
```

### Delete in a script

```bash
formspree forms delete <form-id> --yes
formspree submissions delete <submission-id> --yes
formspree projects delete <project-id> --yes --forms
```

With `--yes`, `projects delete` also needs `--forms` before it deletes a project that has forms. Without `--forms`, the command does not change such a project.

### Read all submissions in a script

```bash
formspree submissions list <form-id> --all --json
```

Without `--all`, the command prints one page. The JSON then holds a `next_cursor` value. Give that value with `--cursor` to get the next page.

The JSON holds a `max_history_days` value, with `--all` and without it. If the value is a number, the plan limits the list to that number of days, and older submissions are not in the JSON. If the value is `null`, the list has the full history.

### Make a retry safe

If a script loses its connection, it cannot know if a create command worked. A second try can then create a second form. To prevent this, give `projects create` and `forms create` an idempotency key. An idempotency key is a text of your choice that identifies one request:

```bash
formspree forms create "Contact" --email you@example.com --idempotency-key contact-form-1
```

For 24 hours, the same key with the same options returns the first result. The command does not create a second form.

### Exit codes

An exit code is a number that a command gives to the script when it stops. The CLI uses these exit codes:

| Code | Meaning                                                                  |
| ---- | ------------------------------------------------------------------------ |
| 0    | The command succeeded.                                                   |
| 1    | The command failed. Formspree refused the request, or an error occurred. |
| 2    | The command line is not valid. Correct it and run the command again.     |
| 3    | Formspree found no item with that ID that your login or key can see.     |
| 4    | There is no login or key, or Formspree does not accept the login or key. |
| 130  | You stopped the command with Ctrl+C.                                     |

`forms validate` exits with 1 when the data is not valid.

With `--json`, a failed command also prints JSON. The README describes the [format of these errors](../README.md#errors-with---json) and the [behavior for AI agents](../README.md#ai-agents).

## Fix common problems

### The terminal cannot find the `formspree` command

Make sure that the install finished without errors. Then open a new terminal window and run `formspree --version`. If the problem stays, the folder where npm puts global commands is not in your path. The command `npm prefix -g` prints the folder that npm installs into. On macOS and Linux, the commands are in its `bin` folder.

### The command says "Not logged in"

Run `formspree login`. In a script, set `FORMSPREE_API_KEY` instead.

### The browser does not open during the login

Copy the link from the terminal and open it in any browser. The browser can be on a different computer.

### The command says that the login code expired

You did not approve the login in time. Run `formspree login` again and approve the new login.

### Formspree does not accept the API key

Make sure that you copied the full key. Make sure that the key is an account API key, which starts with `fsk_`. A deploy key works only with `formspree deploy`.

### The command does not find a form that exists

Run `formspree whoami` to see which accounts your login can use. The form can belong to an account that your login or key cannot see.

### The project is not deleted after its forms are deleted

Formspree needs a short time to remove the forms. Run `formspree projects delete <project-id>` again.

### The deploy says "Deploy key is required"

Give the deploy key with `-k`, or set `FORMSPREE_DEPLOY_KEY`. You find the deploy key under Settings in the dashboard.

### The command prints JSON and you want plain text

The CLI prints JSON when an AI coding agent runs it. Add `--no-json` to get plain text.

## Command list

| Command                                      | Effect                                                    |
| -------------------------------------------- | --------------------------------------------------------- |
| `formspree login`                            | Logs in through your browser.                             |
| `formspree logout`                           | Logs out and cancels the stored login.                    |
| `formspree whoami`                           | Lists the accounts that you can use, and your scopes.     |
| `formspree projects list`                    | Lists your projects.                                      |
| `formspree projects create [name]`           | Creates a project.                                        |
| `formspree projects get <project>`           | Shows a project.                                          |
| `formspree projects rename <project> <name>` | Renames a project.                                        |
| `formspree projects delete [project]`        | Deletes a project and, if you agree, its forms.           |
| `formspree forms list`                       | Lists your forms.                                         |
| `formspree forms create [name]`              | Creates a form.                                           |
| `formspree forms get <form>`                 | Shows a form with its field rules and actions.            |
| `formspree forms update <form>`              | Changes a form.                                           |
| `formspree forms delete [form]`              | Deletes a form and its submissions.                       |
| `formspree forms validate <form> [fields..]` | Tests data against the field rules of a form.             |
| `formspree forms add <key> <name>`           | Adds a form to `formspree.json`.                          |
| `formspree submissions list <form>`          | Lists the submissions of a form, newest first.            |
| `formspree submissions get <submission>`     | Shows one submission.                                     |
| `formspree submissions delete [submission]`  | Deletes one submission.                                   |
| `formspree open [target]`                    | Opens the dashboard, a form, a project, or the help site. |
| `formspree init`                             | Creates an empty `formspree.json`.                        |
| `formspree deploy`                           | Sends `formspree.json` to Formspree.                      |

A value in `<angle brackets>` is required. A value in `[square brackets]` is optional.

These options work with every command:

| Option                 | Effect                                        |
| ---------------------- | --------------------------------------------- |
| `--help`, `-h`         | Shows the help page of the command.           |
| `--json`               | Prints the result as JSON.                    |
| `--version`            | Prints the version number of the CLI.         |
| `--skip-version-check` | Does not look for a later version of the CLI. |

## Environment variables

| Variable                     | Effect                                                                              |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| `FORMSPREE_API_KEY`          | The API key that the CLI uses in place of the stored login.                         |
| `FORMSPREE_DEPLOY_KEY`       | The deploy key that `formspree deploy` uses.                                        |
| `FORMSPREE_DEPLOY_ENV_ALLOW` | The list of variables that `formspree.json` can read during a deploy.               |
| `XDG_CONFIG_HOME`            | If set, the CLI stores the login in `$XDG_CONFIG_HOME/formspree`.                   |
| `FORCE_COLOR`                | If set to `1`, the output has colors and borders when it does not go to a terminal. |
