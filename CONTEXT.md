# Formspree CLI

The command line tool that people and AI agents use to manage their Formspree accounts, projects, forms, and submissions.

## Language

**Formspree port**:
The CLI's one way to ask Formspree for accounts, projects, forms, submissions, and exports. Commands use it and never build a request themselves.
_Avoid_: API client, client, v1 call

**Route**:
How one operation of the Formspree port becomes a request: its method and path, and where each argument goes.
_Avoid_: mapping, endpoint, path

**Endpoint**:
The Formspree server a run talks to: formspree.io, or the server that `FORMSPREE_API_URL` names, such as a review app. Each endpoint has its own login.
_Avoid_: server, base URL, API URL

**Credential**:
What a run's requests carry to show who sends them: an API key when `--key` or `FORMSPREE_API_KEY` gives one, else the endpoint's login. A key beats any login.
_Avoid_: auth, token

**Login offer**:
The question a command asks when its first request finds no usable login: log in now, then send the request again. Asked only where someone can answer.
_Avoid_: login prompt, auth prompt

**Refusal**:
Formspree's answer when it refuses a request. The problem type in the answer names the reason, for example `project-not-empty`.
_Avoid_: error response, rejection

**Form contents**:
What a form is made of: its key, its actions (email, webhook, and apps), its redirect, its reCAPTCHA setting, and its field rules. A form's name and its placement are not part of its contents.
_Avoid_: body options, form options

**Placement**:
Where a new form or project goes: its account, and for a form, its project, by the project's id or name.
_Avoid_: location, target
