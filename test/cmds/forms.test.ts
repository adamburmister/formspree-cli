import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { output, plain } from '../helpers/oauth.ts';
import type { NextStep } from '../../src/types.ts';
import { Refused } from '../../src/formspree.ts';
import { runLine } from '../helpers/runner.ts';
import {
  fakeFormspree,
  notFound,
  type FakeFormspree,
  problem,
  type AccountSeed,
  type FormSeed,
  type ProjectSeed,
} from '../helpers/formspree.ts';
import { setTTY, unsetTTY, answerPrompts } from '../helpers/clack.ts';
import { bannerAt } from '../helpers/banner.ts';
import chalk from 'chalk';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as log from '../../src/log.ts';
import { submitUrl } from '../../src/forms.ts';
import { command as list } from '../../src/cmds/forms/list.ts';
import { command as get } from '../../src/cmds/forms/get.ts';
import { command as create } from '../../src/cmds/forms/create.ts';
import { command as update } from '../../src/cmds/forms/update.ts';
import { command as del } from '../../src/cmds/forms/delete.ts';
import { command as validate } from '../../src/cmds/forms/validate.ts';

/** A project as the tests list it: only what the questions read. */
type ListedProject = Pick<ProjectSeed, 'id' | 'name'> & { account_id?: string };

vi.mock('@clack/prompts', () => import('../helpers/clack.ts'));

const summary = {
  id: 'form_2pn3z4prqzza1',
  name: 'Contact form',
  project_id: 'proj_2pn3r0jq7zz0t',
  hashid: 'xyzabcde',
  url: 'https://formspree.io/f/xyzabcde',
  key: null,
  emails: ['team@acme.example'],
  created_at: 'Tue, 13 Oct 2026 04:20:11 GMT',
  verified: true,
  links: {
    self: 'https://formspree.io/api/v1/forms/form_2pn3z4prqzza1',
    project: 'https://formspree.io/api/v1/projects/proj_2pn3r0jq7zz0t',
    validate: 'https://formspree.io/api/v1/forms/form_2pn3z4prqzza1/validate',
    dashboard: 'https://formspree.io/forms/xyzabcde',
  },
};

const form: FormSeed = {
  ...summary,
  fields: { email: { type: 'email', required: true } },
  captcha: null,
  actions: [
    {
      type: 'email',
      to: ['team@acme.example'],
      status: 'pending_verification',
    },
    { app: 'mailchimp', status: 'needs_connection' },
    { type: 'webhook', status: 'active' },
  ],
};

const VERIFY =
  'Click the verification link that we sent to team@acme.example. To send the link again, go to Linked Emails in your account settings. We do not email submissions to an address until you verify it.';

// What a create answers with, as the server's step registry words it.
const nextSteps: NextStep[] = [
  {
    step: 'wire_endpoint',
    title: 'Connect your form to its endpoint',
    actor: 'agent',
    detail:
      "Set your HTML form's action to links.submit and its method to POST. Or, send JSON to links.submit in a POST request with Accept: application/json.",
  },
  {
    step: 'verify_email',
    title: 'Verify the notification address',
    actor: 'user',
    detail: VERIFY,
    url: 'https://formspree.io/account',
  },
];

let formspree: FakeFormspree;

const made = (): FormSeed => {
  const created = formspree.forms.at(-1);
  if (!created) throw new Error('No form was made');
  return created;
};

const createdBody = (n = 0) => formspree.sent('createForm')[n]?.[0];

const operations = () => formspree.calls.map((call) => call.operation);

const jsonFile = (contents: unknown): string => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'formspree-cli-'));
  const file = path.join(dir, 'form.json');
  fs.writeFileSync(
    file,
    typeof contents === 'string' ? contents : JSON.stringify(contents),
  );
  return file;
};

beforeEach(() => {
  formspree = fakeFormspree();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  unsetTTY();
  process.exitCode = undefined;
});

const other: FormSeed = {
  ...form,
  id: 'form_7kq4m7wvxh3c9',
  name: 'Newsletter',
  hashid: 'mnopqrst',
  url: 'https://formspree.io/f/mnopqrst',
};

const marketingProject: ProjectSeed = {
  id: 'proj_2pn3r0jq7zz0t',
  kind: 'dashboard',
  name: 'Marketing site',
  timezone: null,
  domain_whitelist: null,
};

describe('forms list', () => {
  it('lists forms in a table, under column headers', async () => {
    const loose: FormSeed = {
      ...form,
      id: 'form_7kq4m7wvxh3c9',
      name: null,
      hashid: 'mnopqrst',
      url: 'https://formspree.io/f/mnopqrst',
      project_id: null,
    };
    formspree.forms = [form, loose];

    await runLine(list);

    expect(formspree.calls).toEqual([{ operation: 'listForms', args: [{}] }]);
    expect(output(console.log)).toBe(
      [
        '',
        '  Name           ID                  Project             Form POST URL',
        '  Contact form   form_2pn3z4prqzza1  proj_2pn3r0jq7zz0t  https://formspree.io/f/xyzabcde',
        '  Untitled form  form_7kq4m7wvxh3c9  -                   https://formspree.io/f/mnopqrst',
        '',
      ].join('\n'),
    );
    // Cyan, as the links in `forms get` are. The table above is the same
    // text with the colors off, so the color doesn't move the columns.
    const raw = vi
      .mocked(console.log)
      .mock.calls.map((args) => args.join(' '))
      .join('\n');
    expect(raw).toContain(chalk.cyan('https://formspree.io/f/xyzabcde'));
  });

  it('narrows to one project with --project', async () => {
    formspree.projects = [{ ...marketingProject, id: 'proj_000000000empt' }];
    formspree.forms = [form];

    await runLine(list, '--project proj_000000000empt');

    expect(formspree.calls).toEqual([
      { operation: 'listForms', args: [{ project: 'proj_000000000empt' }] },
    ]);
    expect(output(console.log)).toContain('No forms yet');
    expect(output(console.log)).not.toContain('Contact form');
  });

  it('prints the forms as the API sent them with --json', async () => {
    formspree.forms = [form];

    await runLine(list, '--json');

    expect(JSON.parse(output(console.log))).toEqual(
      formspree.answered('listForms'),
    );
  });

  // Two values would reach the request as a list, under a name that the
  // API does not know, and the filter would be lost.
  it.each(['account', 'project'])(
    'refuses --%s given twice, and sends nothing',
    async (name) => {
      await expect(
        runLine(list, `--${name} one --${name} two`),
      ).rejects.toThrow(`Give --${name} only once`);

      expect(formspree.calls).toEqual([]);
    },
  );

  describe('with --account', () => {
    const agency = 'acct_7d3f9a2c8e1b4f6a0c55';
    const clientSites: ProjectSeed = {
      ...marketingProject,
      id: 'proj_7kq4m7wvxh3c9',
      name: 'Client sites',
      account_id: agency,
    };
    const landingPages: ProjectSeed = {
      ...clientSites,
      id: 'proj_5tz8w2ndbq6f4',
      name: 'Landing pages',
    };
    const newsletter: FormSeed = { ...other, project_id: clientSites.id };
    const waitlist: FormSeed = {
      ...other,
      id: 'form_5tz8w2ndbq6f4',
      name: 'Waitlist',
      hashid: 'abcdwxyz',
      url: 'https://formspree.io/f/abcdwxyz',
      project_id: landingPages.id,
    };

    beforeEach(() => {
      formspree.accounts = [
        { id: 'acct_aaaaaaaaaaaaaaaaaaaa', name: null, kind: 'personal' },
        { id: agency, name: 'Acme Agency', kind: 'team' },
      ];
      formspree.projects = [marketingProject, clientSites, landingPages];
      formspree.forms = [form, newsletter, waitlist];
    });

    it('narrows to one account', async () => {
      await runLine(list, ['--account', agency]);

      expect(formspree.sent('listForms')).toEqual([[{ account: agency }]]);
      const shown = output(console.log);
      expect(shown).toContain('Newsletter');
      expect(shown).toContain('Waitlist');
      expect(shown).not.toContain('Contact form');
    });

    it('narrows to one project of the account with --project', async () => {
      await runLine(list, ['--account', agency, '--project', landingPages.id]);

      expect(formspree.sent('listForms')).toEqual([
        [{ account: agency, project: landingPages.id }],
      ]);
      const shown = output(console.log);
      expect(shown).toContain('Waitlist');
      expect(shown).not.toContain('Newsletter');
      expect(shown).not.toContain('Contact form');
    });

    it("prints only the account's forms with --json", async () => {
      await runLine(list, ['--account', agency, '--json']);

      const printed = JSON.parse(output(console.log)) as {
        forms: { id: string }[];
      };
      expect(printed).toEqual(formspree.answered('listForms'));
      expect(printed.forms.map((listed) => listed.id)).toEqual([
        newsletter.id,
        waitlist.id,
      ]);
    });
  });
});

describe('forms get', () => {
  beforeEach(() => {
    formspree.forms = [form];
  });

  it('shows the fields, captcha and each action with its status', async () => {
    await runLine(get, 'xyzabcde');

    expect(formspree.calls).toEqual([
      { operation: 'getForm', args: ['xyzabcde'] },
    ]);
    const shown = output(console.log);
    // The name is the heading. The id is in the rows, not beside it.
    expect(shown).toMatch(/^ {2}Contact form$/m);
    expect(shown).toContain('https://formspree.io/f/xyzabcde');
    expect(shown).toContain('proj_2pn3r0jq7zz0t');
    expect(shown).toContain('email type email, required');
    expect(shown).toMatch(/reCAPTCHA\s+off/);
    expect(shown).toContain(
      'email to team@acme.example · pending verification',
    );
    expect(shown).toContain('mailchimp · needs connection');
    expect(shown).toContain('webhook · active');
    expect(shown).toContain('https://formspree.io/forms/xyzabcde');
  });

  it('shows the address that the links give to submit to', async () => {
    const submit = 'https://submit.example/f/xyzabcde';
    formspree.forms = [{ ...form, links: { submit } }];

    await runLine(get, 'xyzabcde');

    expect(output(console.log)).toContain(`  Submit to  ${submit}`);
  });

  // A server from before links.submit names the address in one of two
  // older fields.
  it('reads the address to submit to from an older answer', () => {
    const url = 'https://formspree.io/f/xyzabcde';
    const submission_url = 'https://formspree.io/f/older';

    expect(submitUrl({ url, submission_url })).toBe(submission_url);
    expect(submitUrl({ url })).toBe(url);
  });

  // The form's id names it everywhere but a site's code, which needs the
  // hashid. So both are shown, the id first, and either one finds the form.
  it('takes the form id and shows it on a row above the hashid', async () => {
    await runLine(get, 'form_2pn3z4prqzza1');

    expect(formspree.calls).toEqual([
      { operation: 'getForm', args: ['form_2pn3z4prqzza1'] },
    ]);
    expect(output(console.log)).toMatch(
      /^ {2}ID {2,}form_2pn3z4prqzza1\n {2}HashID {2,}xyzabcde$/m,
    );
  });
});

describe('forms create', () => {
  beforeEach(() => {
    formspree.projects = [marketingProject];
    formspree.nextSteps = nextSteps;
  });

  it('builds the body from the flags', async () => {
    await runLine(create, [
      'Contact form',
      '--project',
      'proj_2pn3r0jq7zz0t',
      '--form-key',
      'contact',
      '--email',
      'team@acme.example',
      '--email',
      'sales@acme.example',
      '--webhook',
      'https://hooks.example/formspree',
      '--app',
      'mailchimp',
      '--redirect',
      'https://acme.example/thanks',
      '--no-recaptcha',
      '--idempotency-key',
      'deploy-42',
    ]);

    expect(formspree.sent('createForm')).toEqual([
      [
        {
          name: 'Contact form',
          key: 'contact',
          redirect: 'https://acme.example/thanks',
          captcha: null,
          actions: [
            {
              type: 'email',
              to: ['team@acme.example', 'sales@acme.example'],
            },
            { type: 'webhook', url: 'https://hooks.example/formspree' },
            { app: 'mailchimp' },
          ],
          project_id: 'proj_2pn3r0jq7zz0t',
        },
        { idempotencyKey: 'deploy-42' },
      ],
    ]);
    expect(made()).toMatchObject({
      name: 'Contact form',
      key: 'contact',
      project_id: 'proj_2pn3r0jq7zz0t',
    });
  });

  it('names a project and account, and turns reCAPTCHA on', async () => {
    formspree.accounts = [
      { id: 'acct_7d3f9a2c8e1b4f6a0c55', name: 'Acme Agency', kind: 'team' },
    ];

    await runLine(create, [
      '--project-name',
      'Marketing site',
      '--account',
      'acct_7d3f9a2c8e1b4f6a0c55',
      '--email',
      'team@acme.example',
      '--recaptcha',
    ]);

    expect(createdBody()).toEqual({
      captcha: { type: 'recaptcha' },
      actions: [{ type: 'email', to: ['team@acme.example'] }],
      project: 'Marketing site',
      account_id: 'acct_7d3f9a2c8e1b4f6a0c55',
    });
  });

  it('keeps the placement in a --from file, unless a flag says otherwise', async () => {
    const from = jsonFile({ name: 'Contact form', project: 'Docs' });

    await runLine(create, ['--from', from]);
    await runLine(create, ['--from', from, '--project-name', 'Marketing site']);

    expect(formspree.sent('createForm').map(([body]) => body)).toEqual([
      { name: 'Contact form', project: 'Docs' },
      { name: 'Contact form', project: 'Marketing site' },
    ]);
  });

  it('puts the form in the project with that name, made only if missing', async () => {
    await runLine(create, ['--project-name', 'Marketing site']);
    await runLine(create, ['--project-name', 'Landing pages']);
    await runLine(create, ['--project-name', 'Landing pages']);

    const [first, second, third] = formspree.forms.map(
      (form) => form.project_id,
    );
    expect(first).toBe(marketingProject.id);
    expect(third).toBe(second);
    expect(formspree.projects.map((project) => project.name)).toEqual([
      'Marketing site',
      'Landing pages',
    ]);
  });

  it("puts a form that names no project in the account's Default Project", async () => {
    await runLine(create, ['Contact form']);
    await runLine(create, 'Newsletter');

    const [first, second] = formspree.forms.map((form) => form.project_id);
    expect(second).toBe(first);
    expect(formspree.projects.map((project) => project.name)).toEqual([
      'Marketing site',
      'Default Project',
    ]);
  });

  it('shows the endpoint and what is left to do', async () => {
    const { framed } = answerPrompts();

    await runLine(create, ['Contact form', '--email', 'team@acme.example']);

    const { id, hashid, url } = made();
    // One note says it was created, over its details, and what's left
    // is in a box. The HTML between them has nothing around it.
    expect(framed.map(({ kind, title }) => `${kind}: ${title}`)).toEqual([
      'note: Form created: Contact form',
      'box: Next steps',
    ]);
    expect(framed.every((drawn) => !drawn.stderr)).toBe(true);
    expect(output(console.log).match(/Form created/g)).toHaveLength(1);

    const [details, steps] = framed;
    expect(details?.message).toMatch(
      new RegExp(`^Submit to {2}${url.replaceAll('.', '\\.')}$`, 'm'),
    );
    // The id is on a row of its own, directly above the hashid.
    expect(details?.message).toMatch(
      new RegExp(`^ID {2,}${id}\\nHashID {2,}${hashid}$`, 'm'),
    );
    expect(details?.message).toContain(
      'email to team@acme.example · pending verification',
    );
    // Off a set of questions, the note stands on its own.
    expect(details?.guide).toBe(false);
    // The HTML above is the agent's step, so the box has the user's.
    expect(steps?.message).toBe(
      [
        '- Verify the notification address',
        `  ${VERIFY}`,
        '  https://formspree.io/account',
      ].join('\n'),
    );
    expect(process.exitCode).toBeUndefined();
  });

  it('prints the form as plain text when the output is piped', async () => {
    vi.stubEnv('FORCE_COLOR', '0');
    const { framed } = answerPrompts();

    await runLine(create, ['Contact form']);
    vi.unstubAllEnvs();

    // Nothing is framed: no note, no box.
    const { id, url } = made();
    expect(framed).toEqual([]);
    const shown = output(console.log).split('\n');
    expect(shown[0]).toBe('✔ Form created: Contact form');
    expect(output(console.log)).toMatch(new RegExp(`^ {2}ID {2,}${id}$`, 'm'));
    expect(shown).toContain('  Next steps:');
    expect(shown).toContain('  - Verify the notification address');
    expect(shown).toContain(`    ${VERIFY}`);
    expect(output(console.log)).toContain(`  Submit to  ${url}`);
  });

  describe("the new form's id", () => {
    // What turns text the Formspree red, as the banner is.
    const RED = chalk.bold.red('|').split('|')[0];
    const raw = (): string =>
      vi
        .mocked(console.log)
        .mock.calls.map((args) => args.join(' '))
        .join('\n');

    it('is printed in the Formspree red, as the banner is', async () => {
      answerPrompts();

      await runLine(create, ['Contact form']);

      const { id } = made();
      expect(raw()).toContain(`${RED}${id}`);
      expect(log.banner()).toContain(`${RED}█`);
      // Still the same words: the id is on its own row, under the title.
      expect(output(console.log)).toContain('Form created: Contact form\n');
      expect(output(console.log)).toMatch(new RegExp(`^ID {2,}${id}$`, 'm'));
    });

    it('is left gray where the form is only listed', async () => {
      formspree.forms = [form];

      await runLine(list);

      expect(output(console.log)).toContain('form_2pn3z4prqzza1');
      expect(raw()).not.toContain(RED);
    });

    it('is not red where the form is only shown', async () => {
      formspree.forms = [form];

      await runLine(get, 'form_2pn3z4prqzza1');

      expect(output(console.log)).toMatch(/^ {2}ID {2,}form_2pn3z4prqzza1$/m);
      expect(raw()).not.toContain(RED);
    });
  });

  it('takes the form from --from, with flags set over it', async () => {
    const from = jsonFile({
      name: 'From the file',
      fields: { email: { type: 'email', required: true } },
      actions: [
        { type: 'email', to: 'file@acme.example' },
        {
          type: 'autoresponse',
          fromName: 'Acme',
          subject: 'Hi',
          message: 'Thanks',
        },
        { app: 'slack' },
      ],
    });

    await runLine(create, [
      'From the flag',
      '--from',
      from,
      '--email',
      'flag@acme.example',
      '--app',
      'mailchimp',
    ]);

    expect(createdBody()).toEqual({
      name: 'From the flag',
      fields: { email: { type: 'email', required: true } },
      actions: [
        {
          type: 'autoresponse',
          fromName: 'Acme',
          subject: 'Hi',
          message: 'Thanks',
        },
        { app: 'slack' },
        { type: 'email', to: ['flag@acme.example'] },
        { app: 'mailchimp' },
      ],
    });
  });

  it("says why the API refuses a --from file's field that a form doesn't have", async () => {
    await runLine(create, [
      '--from',
      jsonFile({ name: 'Contact form', nmae: 'x' }),
    ]);

    expect(output(console.error)).toContain(
      'nmae: Extra inputs are not permitted',
    );
    expect(formspree.forms).toEqual([]);
    expect(process.exitCode).toBe(1);
  });

  it.each([
    ['{"name": ', 'is not valid JSON'],
    ['["a form"]', 'must hold a JSON object'],
  ])('refuses a --from file holding %s', async (contents, reason) => {
    await runLine(create, ['--from', jsonFile(contents)]);

    expect(formspree.calls).toEqual([]);
    expect(output(console.error)).toContain(reason);
    expect(process.exitCode).toBe(2);
  });

  it("sends on entries in a file's actions that are not actions, beside a flag's", async () => {
    formspree.fail(
      'createForm',
      new Refused(
        422,
        problem(422, 'Fix the fields listed in errors and try again.', {
          errors: [{ path: 'actions.0', message: 'Not an action.' }],
        }),
      ),
    );
    const from = jsonFile({
      actions: [null, 'nope', 5, { type: 'email', to: 'file@acme.example' }],
    });

    await runLine(create, [
      '--from',
      from,
      '--email',
      'flag@acme.example',
      '--json',
    ]);

    // The flag replaces the file's email action. What isn't an action is
    // of no kind, so it's left for the API to refuse, not tripped over.
    expect(createdBody()).toEqual({
      actions: [null, 'nope', 5, { type: 'email', to: ['flag@acme.example'] }],
    });
    expect(JSON.parse(output(console.log)).errors).toEqual([
      { path: 'actions.0', message: 'Not an action.' },
    ]);
    expect(process.exitCode).toBe(1);
  });

  it("leaves a file's action with no usable type where it is", async () => {
    const from = jsonFile({ actions: [{ type: 7 }, { to: 'x@acme.example' }] });
    // The server is the one to refuse it.
    formspree.fail(
      'createForm',
      new Refused(
        422,
        problem(422, 'Fix each field in errors, then send the request again.', {
          errors: [
            {
              path: 'actions.0.type',
              message: 'Input should be a valid string',
            },
          ],
        }),
      ),
    );

    await runLine(create, [
      '--from',
      from,
      '--webhook',
      'https://hooks.example/formspree',
    ]);

    expect(createdBody()).toEqual({
      actions: [
        { type: 7 },
        { to: 'x@acme.example' },
        { type: 'webhook', url: 'https://hooks.example/formspree' },
      ],
    });
  });

  it('refuses a --from file that is not there', async () => {
    await runLine(create, '--from /nowhere/form.json');

    expect(formspree.calls).toEqual([]);
    expect(output(console.error)).toContain(
      '/nowhere/form.json could not be read',
    );
    expect(process.exitCode).toBe(2);
  });

  it('refuses --from with --stdin', async () => {
    await expect(
      runLine(create, ['--from', jsonFile({}), '--stdin']),
    ).rejects.toThrow('Arguments from and stdin are mutually exclusive');

    expect(formspree.calls).toEqual([]);
  });

  it.each([
    ['--project-name', 'project-name', 'Marketing site'],
    ['--account', 'account', 'acct_7d3f9a2c8e1b4f6a0c55'],
  ])('refuses --project with %s', async (flag, name, value) => {
    await expect(
      runLine(create, ['--project', 'proj_2pn3r0jq7zz0t', flag, value]),
    ).rejects.toThrow(`Arguments project and ${name} are mutually exclusive`);

    expect(formspree.calls).toEqual([]);
  });

  it('lists what to fix in a body the server refuses', async () => {
    formspree.fail(
      'createForm',
      new Refused(
        422,
        problem(422, 'Fix the fields listed in errors and try again.', {
          errors: [
            {
              path: 'actions.0.app',
              message: 'Use one of the apps in allowed.',
              allowed: ['mailchimp', 'slack'],
            },
            { path: '', message: 'Send project_id or project, not both.' },
          ],
          example: { name: 'Contact form' },
        }),
      ),
    );

    await runLine(create, '--app fax');

    const shown = output(console.error);
    expect(shown).toContain(
      'Fix the fields listed in errors and try again. (422)',
    );
    expect(shown).toContain(
      'actions.0.app: Use one of the apps in allowed. (allowed: mailchimp, slack)',
    );
    expect(shown).toContain('  Send project_id or project, not both.');
    expect(process.exitCode).toBe(1);
  });

  it('prints a refusal as JSON with --json, and still fails', async () => {
    const refusal = problem(422, 'Fix the fields listed in errors.', {
      errors: [{ path: 'key', message: 'Another form has this key.' }],
    });
    formspree.fail('createForm', new Refused(422, refusal));

    await runLine(create, '--form-key contact --json');

    expect(JSON.parse(output(console.log))).toEqual(refusal);
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
  });

  it('links to the plans when the plan does not include something', async () => {
    formspree.fail(
      'createForm',
      new Refused(
        403,
        problem(403, "The account's plan doesn't include a custom redirect.", {
          next_steps: [
            {
              step: 'upgrade_plan',
              title: 'Upgrade the plan',
              actor: 'user',
              detail: 'Compare plans and upgrade in the dashboard.',
              url: 'https://formspree.io/plans',
            },
          ],
        }),
      ),
    );

    const { framed } = answerPrompts();

    await runLine(create, '--redirect https://acme.example/thanks');

    const shown = output(console.error);
    expect(shown).toContain("doesn't include a custom redirect. (403)");
    // The way out is boxed too, on stderr with the error.
    expect(framed).toEqual([
      {
        kind: 'box',
        title: 'Next steps',
        message: [
          '- Upgrade the plan',
          '  Compare plans and upgrade in the dashboard.',
          '  https://formspree.io/plans',
        ].join('\n'),
        stderr: true,
        guide: false,
      },
    ]);
    expect(output(console.log)).not.toContain('https://formspree.io/plans');
    expect(process.exitCode).toBe(1);
  });

  it("says an error's agent step as the CLI command for it", async () => {
    const { framed } = answerPrompts();

    await runLine(create, '--project nope');

    // The step's API call is said as the command that makes it.
    expect(output(console.error)).toContain(
      'project_id: That is not a project id. project_id must be a project id, like proj_2pn3r0jq7zz0t.',
    );
    expect(framed).toEqual([
      {
        kind: 'box',
        title: 'Next steps',
        message: [
          '- List the projects that you can use',
          '  formspree projects list',
        ].join('\n'),
        stderr: true,
        guide: false,
      },
    ]);
    expect(output(console.error)).not.toContain('every id that you can use');
    expect(output(console.error)).not.toContain('/api/v1/projects');
    expect(process.exitCode).toBe(1);
  });
});

describe('forms create, showing how to use the form', () => {
  const websiteSnippet = (url: string) => [
    '<!-- modify this form HTML and place wherever you want your form -->',
    '<form',
    `  action="${url}"`,
    '  method="POST"',
    '>',
    '  <label>',
    '    Your email:',
    '    <input type="email" name="email">',
    '  </label>',
    '  <label>',
    '    Your message:',
    '    <textarea name="message"></textarea>',
    '  </label>',
    '  <!-- your other form fields go here -->',
    '  <button type="submit">Send</button>',
    '</form>',
  ];

  // Console output with its colors, to see what was highlighted.
  const colored = () =>
    vi
      .mocked(console.log)
      .mock.calls.map((args) => args.join(' '))
      .join('\n');

  const createWith = (fields: NonNullable<FormSeed['fields']>) =>
    runLine(create, ['Contact form', '--from', jsonFile({ fields })]);

  beforeEach(() => {
    formspree.nextSteps = nextSteps;
  });

  it("prints the dashboard's HTML snippet for a form with no field rules", async () => {
    const { framed } = answerPrompts();

    await runLine(create, ['Contact form']);

    expect(output(console.log)).toContain(
      websiteSnippet(made().url)
        .map((line) => `  ${line}`)
        .join('\n'),
    );
    // Nothing is drawn around it, so it copies out of the terminal clean.
    expect(framed.some((drawn) => drawn.message.includes('<form'))).toBe(false);
  });

  it('links to the code examples in the dashboard', async () => {
    await runLine(create, ['Contact form']);

    const shown = output(console.log);
    const examples = `${made().links?.dashboard}/integration`;
    expect(shown).toContain(`Code examples  ${examples}`);
  });

  it('leaves out the step the snippet already covers', async () => {
    await runLine(create, ['Contact form']);

    const shown = output(console.log);
    expect(shown).not.toContain("Set your HTML form's action");
    expect(shown).toContain(VERIFY);
  });

  it('prints no next steps when wiring the endpoint was the only one', async () => {
    formspree.nextSteps = [nextSteps[0]!];
    const { framed } = answerPrompts();

    await runLine(create, ['Contact form']);

    expect(framed.map((drawn) => drawn.title)).toEqual([
      'Form created: Contact form',
    ]);
  });

  it("builds the snippet from the form's own fields when it has rules", async () => {
    await createWith({
      name: { required: true },
      email: { type: 'email', required: true },
      age: { type: 'numeric' },
      when: { type: 'datetime-local' },
      site: { type: 'url' },
      cv: { type: 'file' },
      message: { required: true },
    });

    const shown = output(console.log);
    expect(shown).toContain('  enctype="multipart/form-data"');
    expect(shown).toContain(
      'Name:\n      <input type="text" name="name" required>',
    );
    expect(shown).toContain('<input type="email" name="email" required>');
    expect(shown).toContain('<input type="number" name="age">');
    expect(shown).toContain('<input type="datetime-local" name="when">');
    expect(shown).toContain('<input type="url" name="site">');
    expect(shown).toContain('<input type="file" name="cv">');
    expect(shown).toContain(
      'Your message:\n      <textarea name="message" required></textarea>\n    </label>\n    <!-- your other',
    );
    expect(shown.match(/name="email"/g)).toHaveLength(1);
  });

  it("keeps the dashboard's email and message beside a form's own fields", async () => {
    await createWith({ phone: { required: true } });

    const shown = output(console.log);
    const order = ['name="phone" required', 'name="email"', 'name="message"'];
    expect(order.map((text) => shown.indexOf(text))).toEqual(
      order.map((text) => shown.indexOf(text)).sort((a, b) => a - b),
    );
    expect(shown).toContain('Phone:');
    expect(shown).toContain(
      'Your email:\n      <input type="email" name="email">',
    );
    expect(shown).toContain('<textarea name="message"></textarea>');
  });

  it('gives the message an input of its own type when its rules name one', async () => {
    await createWith({ message: { type: 'file', required: true } });

    const shown = output(console.log);
    // A textarea couldn't upload it.
    expect(shown).toContain(
      'Your message:\n      <input type="file" name="message" required>',
    );
    expect(shown).not.toContain('<textarea');
    expect(shown).toContain('  enctype="multipart/form-data"');
  });

  it('keeps the message a textarea when its rules say it is text', async () => {
    await createWith({ message: { type: 'text', required: true } });

    expect(output(console.log)).toContain(
      '<textarea name="message" required></textarea>',
    );
  });

  it('adds no enctype without a file field', async () => {
    await createWith({ email: { type: 'email', required: true } });

    expect(output(console.log)).not.toContain('enctype');
  });

  it('escapes a field name that would break the HTML', async () => {
    await createWith({ 'a"b<c>&': {} });

    expect(output(console.log)).toContain(
      '<input type="text" name="a&quot;b&lt;c&gt;&amp;">',
    );
  });

  it('colors the snippet without changing a character of it', async () => {
    // The tests run with colors on: see vitest.config.ts.
    await runLine(create, ['Contact form']);

    const { url } = made();
    const snippet = websiteSnippet(url);
    const raw = colored();
    // Comments, tag names, attribute names and attribute values.
    expect(raw).toContain(chalk.gray(snippet[0]));
    expect(raw).toContain(`${chalk.gray('<')}${chalk.cyan('form')}`);
    expect(raw).toContain(
      `${chalk.yellow('action')}=${chalk.green(`"${url}"`)}`,
    );
    expect(raw).toContain(`${chalk.gray('</')}${chalk.cyan('label')}`);
    expect(raw).toContain('\u001b[');

    expect(output(console.log)).toContain(
      snippet.map((line) => `  ${line}`).join('\n'),
    );
  });

  it('prints no snippet with --json', async () => {
    const { framed } = answerPrompts();

    await runLine(create, ['Contact form', '--json']);

    expect(JSON.parse(output(console.log))).toEqual(
      formspree.answered('createForm').body,
    );
    expect(framed).toEqual([]);
  });
});

describe('forms create, asking', () => {
  const account: AccountSeed = {
    id: 'acct_7d3f9a2c8e1b4f6a0c55',
    name: 'Acme Agency',
    kind: 'team',
  };
  const personal: AccountSeed = {
    id: 'acct_aaaaaaaaaaaaaaaaaaaa',
    name: null,
    kind: 'personal',
  };
  const marketing: ListedProject = {
    id: 'proj_2pn3r0jq7zz0t',
    name: 'Marketing site',
  };
  const docs: ListedProject = { id: 'proj_0000000000dcs', name: 'Docs' };

  // The questions, as the stand-in for clack records them.
  const NAME = {
    kind: 'text',
    message: 'Form name',
    placeholder: 'New Form',
  };
  const PROJECT = {
    kind: 'select',
    message: 'Project',
    options: ['Marketing site', 'Docs', 'Default Project', 'New project…'],
  };
  const PROJECT_NAME = {
    kind: 'text',
    message: 'Project name',
    placeholder: 'Default Project',
  };
  const ACCOUNT = {
    kind: 'select',
    message: 'Account',
    options: ['Personal account', 'Acme Agency'],
  };
  const EMAIL = {
    kind: 'text',
    message: 'Email submissions to (optional)',
    placeholder: 'you@example.com, team@example.com',
  };
  const WEBHOOK = {
    kind: 'text',
    message: 'Webhook URL (optional)',
    placeholder: 'https://example.com/hook',
  };
  const APPS = expect.objectContaining({
    kind: 'multiselect',
    message: 'Apps to connect (optional)',
  });
  const REDIRECT = {
    kind: 'text',
    message: 'Redirect after submitting (optional)',
    placeholder: 'https://example.com/thanks',
  };
  const RECAPTCHA = {
    kind: 'select',
    message: 'reCAPTCHA',
    options: ['On', 'Off'],
  };
  const CONTENTS = [EMAIL, WEBHOOK, APPS, REDIRECT, RECAPTCHA];

  const seed = ({
    accounts = [account],
    projects = [marketing, docs],
  }: {
    accounts?: AccountSeed[];
    projects?: ListedProject[];
  }) => {
    formspree.accounts = accounts;
    formspree.projects = projects.map((listed) => ({
      kind: 'dashboard',
      timezone: null,
      domain_whitelist: null,
      ...listed,
    }));
  };

  beforeEach(() => {
    formspree.nextSteps = nextSteps;
    setTTY(true);
  });

  it('asks for every value when no option is given', async () => {
    seed({});
    const { asked, framed, outro } = answerPrompts([
      'Contact form',
      'Docs',
      'team@acme.example, sales@acme.example',
      'https://hooks.example/formspree',
      ['Slack', 'Mailchimp'],
      'https://acme.example/thanks',
      'Off',
    ]);

    await runLine(create);

    expect(asked).toEqual([NAME, PROJECT, ...CONTENTS]);
    expect(operations()).toEqual([
      'listAccounts',
      'listProjects',
      'createForm',
    ]);
    expect(createdBody()).toEqual({
      name: 'Contact form',
      redirect: 'https://acme.example/thanks',
      captcha: null,
      actions: [
        { type: 'email', to: ['team@acme.example', 'sales@acme.example'] },
        { type: 'webhook', url: 'https://hooks.example/formspree' },
        { app: 'slack' },
        { app: 'mailchimp' },
      ],
      project_id: 'proj_0000000000dcs',
    });
    expect(framed.map(({ kind, title }) => `${kind}: ${title}`)).toEqual([
      'note: Form created: Contact form',
      'box: Next steps',
    ]);
    expect(outro).toHaveBeenCalledWith(
      'Add it to your site with the HTML below.',
      expect.anything(),
    );
    // Then the HTML with nothing around it.
    const shown = output(console.log);
    expect(shown).toContain('  <form');
    expect(shown).toContain('Code examples');
  });

  it('asks again for an email address or URL the API would refuse', async () => {
    seed({});
    const { asked } = answerPrompts([
      '',
      '',
      'not-an-address',
      'team@acme.example',
      'hooks.example/formspree',
      'https://hooks.example/formspree',
      [],
      'ftp://acme.example/thanks',
      'https://acme.example/thanks',
    ]);

    await runLine(create);

    // The stand-in asks again within the one question, as clack does.
    expect(asked).toEqual([NAME, PROJECT, ...CONTENTS]);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      redirect: 'https://acme.example/thanks',
      actions: [
        { type: 'email', to: ['team@acme.example'] },
        { type: 'webhook', url: 'https://hooks.example/formspree' },
      ],
    });
  });

  it('sends the default name, with reCAPTCHA off, when every question is left as it is', async () => {
    seed({});
    answerPrompts([]);

    await runLine(create);

    expect(createdBody()).toEqual({ name: 'New Form', captcha: null });
    expect(process.exitCode).toBeUndefined();
  });

  it('skips the name question when the name was given', async () => {
    seed({});
    const { asked } = answerPrompts([]);

    await runLine(create, ['Contact form']);

    expect(asked).toEqual([PROJECT, ...CONTENTS]);
    expect(createdBody()).toEqual({ name: 'Contact form', captcha: null });
  });

  it('asks for a name, and insists on one, when a new project is picked', async () => {
    seed({});
    const { asked } = answerPrompts([
      '',
      'New project…',
      '  ',
      'Landing pages',
    ]);

    await runLine(create);

    expect(asked.slice(0, 3)).toEqual([
      NAME,
      PROJECT,
      { kind: 'text', message: 'Project name' },
    ]);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      project: 'Landing pages',
    });
  });

  it('offers the default project once, starting on it when it exists', async () => {
    const standing = { id: 'proj_0000000000def', name: 'Default Project' };
    seed({ projects: [marketing, standing] });
    const { asked } = answerPrompts([]);

    await runLine(create);

    expect(asked[1]?.options).toEqual([
      'Marketing site',
      'Default Project',
      'New project…',
    ]);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      project_id: 'proj_0000000000def',
    });
  });

  it("asks for a project's name when there are none to pick from", async () => {
    seed({ projects: [] });
    const { asked } = answerPrompts(['', 'Landing pages']);

    await runLine(create);

    expect(asked[1]).toEqual(PROJECT_NAME);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      project: 'Landing pages',
    });
  });

  it('still asks when the login cannot list projects', async () => {
    seed({});
    formspree.fail(
      'listProjects',
      new Refused(403, problem(403, 'This key lacks projects:read.')),
    );
    const { asked } = answerPrompts(['Contact form']);

    await runLine(create);

    expect(asked[1]).toEqual(PROJECT_NAME);
    expect(createdBody()).toEqual({ name: 'Contact form', captcha: null });
    expect(output(console.error)).not.toContain('projects:read');
    expect(process.exitCode).toBeUndefined();
  });

  it('asks which account when there are several and no existing project is picked', async () => {
    seed({ accounts: [personal, account] });
    const { asked } = answerPrompts(['', 'Default Project', 'Acme Agency']);

    await runLine(create);

    expect(asked).toEqual([NAME, PROJECT, ACCOUNT, ...CONTENTS]);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      account_id: 'acct_7d3f9a2c8e1b4f6a0c55',
    });
  });

  it('asks for no account when an existing project is picked', async () => {
    seed({ accounts: [personal, account] });
    const { asked } = answerPrompts(['', 'Marketing site']);

    await runLine(create);

    expect(asked).toEqual([NAME, PROJECT, ...CONTENTS]);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      project_id: 'proj_2pn3r0jq7zz0t',
    });
  });

  it('lists the apps to tick by name, and sends the ids of the ones ticked', async () => {
    seed({});
    const { asked } = answerPrompts([
      '',
      '',
      '',
      '',
      ['GitHub', 'Google Sheets'],
    ]);

    await runLine(create);

    // Each app is listed by the name people know it by, not the API's id.
    const apps = asked.find((question) => question.kind === 'multiselect');
    expect(apps?.options).toHaveLength(25);
    expect(apps?.options?.slice(0, 4)).toEqual([
      'ActiveCampaign',
      'Airtable',
      'Asana',
      'Constant Contact',
    ]);
    expect(apps?.options).toContain('Zendesk');
    expect(apps?.options).not.toContain('googlesheets');
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      actions: [{ app: 'github' }, { app: 'googlesheets' }],
    });
  });

  it.each([
    ['On', { type: 'recaptcha' }],
    ['Off', null],
  ])('turns reCAPTCHA %s', async (choice, captcha) => {
    seed({});
    answerPrompts(['', '', '', '', [], '', choice]);

    await runLine(create);

    expect(createdBody()).toEqual({ name: 'New Form', captcha });
  });

  it('asks for the rest when --project says where the form goes', async () => {
    seed({ accounts: [personal, account] });
    const { asked } = answerPrompts(['Contact form', 'team@acme.example']);

    await runLine(create, '--project proj_2pn3r0jq7zz0t');

    expect(asked).toEqual([NAME, ...CONTENTS]);
    // Nothing to pick from, so the projects aren't listed.
    expect(operations()).toEqual(['listAccounts', 'createForm']);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'Contact form',
      actions: [{ type: 'email', to: ['team@acme.example'] }],
      project_id: 'proj_2pn3r0jq7zz0t',
    });
  });

  it('asks for the account, not the project, when --project-name is given', async () => {
    seed({ accounts: [personal, account] });
    const { asked } = answerPrompts(['', 'Acme Agency']);

    await runLine(create, ['--project-name', 'Landing pages']);

    expect(asked).toEqual([NAME, ACCOUNT, ...CONTENTS]);
    expect(createdBody()).toEqual({
      captcha: null,
      name: 'New Form',
      project: 'Landing pages',
      account_id: 'acct_7d3f9a2c8e1b4f6a0c55',
    });
  });

  describe('with --account', () => {
    const theirs = { ...marketing, account_id: account.id };
    const mine = { ...docs, account_id: personal.id };

    it("lists only that account's projects, and sends a picked one alone", async () => {
      seed({ accounts: [personal, account], projects: [mine, theirs] });
      const { asked } = answerPrompts(['', 'Marketing site']);

      await runLine(create, ['--account', account.id]);

      expect(asked[1]?.options).toEqual([
        'Marketing site',
        'Default Project',
        'New project…',
      ]);
      expect(asked).toHaveLength(7);
      // The API takes a project or an account, not both.
      expect(createdBody()).toEqual({
        captcha: null,
        name: 'New Form',
        project_id: 'proj_2pn3r0jq7zz0t',
      });
    });

    it('asks for no account, and sends the one given', async () => {
      seed({ accounts: [personal, account], projects: [mine, theirs] });
      const { asked } = answerPrompts([]);

      await runLine(create, ['--account', account.id]);

      expect(asked.map((question) => question.message)).not.toContain(
        'Account',
      );
      expect(createdBody()).toEqual({
        captcha: null,
        name: 'New Form',
        account_id: account.id,
      });
    });
  });

  it.each([
    ['--form-key', '--form-key contact'],
    ['--email', '--email team@acme.example'],
    ['--webhook', '--webhook https://acme.example/hook'],
    ['--app', '--app slack'],
    ['--redirect', '--redirect https://acme.example/thanks'],
    ['--recaptcha', '--recaptcha'],
    ['--no-recaptcha', '--no-recaptcha'],
    ['--stdin', '--stdin'],
  ])('asks nothing when %s gives some of the contents', async (_case, line) => {
    seed({});
    // What --stdin reads: fd 0, which a test has no input on.
    const read = fs.readFileSync;
    vi.spyOn(fs, 'readFileSync').mockImplementation(((
      file: fs.PathOrFileDescriptor,
      ...rest: [BufferEncoding]
    ) => (file === 0 ? '{}' : read(file, ...rest))) as typeof fs.readFileSync);
    const { asked } = answerPrompts([]);

    await runLine(create, line);

    expect(asked).toEqual([]);
    expect(operations()).toEqual(['createForm']);
  });

  it('asks nothing when --from is given', async () => {
    seed({});
    const { asked } = answerPrompts([]);

    await runLine(create, ['--from', jsonFile({ name: 'From the file' })]);

    expect(asked).toEqual([]);
    expect(operations()).toEqual(['createForm']);
  });

  // The list of accounts says what the credential can do: its scopes, and
  // the one project or form that an API key is limited to.
  describe('when the credential is limited', () => {
    const ONLY_PROJECT =
      'This API key can use only one project. Send the id of that project as project_id.';
    const limited = {
      scopes: ['projects:read', 'project.forms:write'],
      project_id: marketing.id,
      form_id: null,
    };

    it('offers only the project that an API key is limited to', async () => {
      // The server lists only that project to such a key.
      seed({ projects: [marketing] });
      formspree.credential = limited;
      const { asked } = answerPrompts([]);

      await runLine(create);

      expect(asked).toEqual([
        NAME,
        { ...PROJECT, options: ['Marketing site'] },
        ...CONTENTS,
      ]);
      expect(createdBody()).toEqual({
        captcha: null,
        name: 'New Form',
        project_id: 'proj_2pn3r0jq7zz0t',
      });
    });

    it.each([
      [
        'an API key with full access',
        ['projects:write', 'project.forms:write'],
      ],
      [
        'a login',
        ['projects:write', 'project.forms:write', 'submissions:write'],
      ],
    ])('keeps every choice for %s to one project', async (_case, scopes) => {
      seed({ projects: [marketing] });
      formspree.credential = { scopes, project_id: null, form_id: null };
      const { asked } = answerPrompts([]);

      await runLine(create);

      expect(asked[1]?.options).toEqual([
        'Marketing site',
        'Default Project',
        'New project…',
      ]);
      // The cursor still starts on the default project.
      expect(createdBody()).toEqual({ captcha: null, name: 'New Form' });
    });

    it('offers no new project without projects:write', async () => {
      seed({});
      formspree.credential = { ...limited, project_id: null };
      const { asked } = answerPrompts([]);

      await runLine(create);

      // The API makes a missing default project without that scope.
      expect(asked[1]?.options).toEqual([
        'Marketing site',
        'Docs',
        'Default Project',
      ]);
    });

    it("offers the key's one project when it cannot list projects", async () => {
      seed({});
      formspree.credential = { ...limited, scopes: ['project.forms:write'] };
      formspree.fail(
        'listProjects',
        new Refused(403, problem(403, 'This key lacks projects:read.')),
      );
      const { asked } = answerPrompts([]);

      await runLine(create);

      // The question still says where the form goes.
      expect(asked).toEqual([
        NAME,
        { ...PROJECT, options: ["This API key's project"] },
        ...CONTENTS,
      ]);
      expect(createdBody()).toEqual({
        captcha: null,
        name: 'New Form',
        project_id: 'proj_2pn3r0jq7zz0t',
      });
    });

    it('offers the default project alone when none is listed and none can be made', async () => {
      seed({ projects: [] });
      formspree.credential = { ...limited, project_id: null };
      const { asked } = answerPrompts([]);

      await runLine(create);

      // A name typed here would need projects:write, unless it exists.
      expect(asked[1]).toEqual({ ...PROJECT, options: ['Default Project'] });
      expect(createdBody()).toEqual({ captcha: null, name: 'New Form' });
    });

    it("takes --account when the key's one project is in that account", async () => {
      seed({ accounts: [account, personal], projects: [marketing] });
      formspree.credential = limited;
      const { asked } = answerPrompts([]);

      await runLine(create, ['--account', account.id]);

      expect(asked[1]).toEqual({ ...PROJECT, options: ['Marketing site'] });
      expect(createdBody()).toEqual({
        captcha: null,
        name: 'New Form',
        project_id: 'proj_2pn3r0jq7zz0t',
      });
    });

    // The form is not put in the key's project against --account.
    it("asks nothing when --account names an account that the key's one project is not in", async () => {
      seed({ accounts: [account, personal], projects: [marketing] });
      formspree.credential = limited;
      formspree.fail(
        'createForm',
        new Refused(403, problem(403, ONLY_PROJECT)),
      );
      const { asked } = answerPrompts([]);

      await runLine(create, ['--account', personal.id]);

      expect(asked).toEqual([]);
      expect(createdBody()).toEqual({ account_id: personal.id });
      expect(output(console.error)).toContain(`${ONLY_PROJECT} (403)`);
      expect(formspree.forms).toEqual([]);
    });

    // The server refuses these whatever the answers are, so the request
    // goes out as it does where nobody can answer, and the refusal says why.
    it.each([
      [
        'the key is limited to one form',
        { ...limited, project_id: null, form_id: 'form_2pn3z4prqzza1' },
        [],
        'This API key can use only one form. It cannot create anything.',
      ],
      [
        'the credential lacks project.forms:write',
        { scopes: ['project.forms:read'], project_id: null, form_id: null },
        [],
        'This request needs the project.forms:write scope, and this API key does not have it.',
      ],
      [
        "--project-name names the one project of the key, which needs the project's id",
        limited,
        ['--project-name', 'Marketing site'],
        ONLY_PROJECT,
      ],
    ])('asks nothing when %s', async (_case, credential, line, detail) => {
      seed({ projects: [marketing] });
      formspree.credential = credential;
      formspree.fail('createForm', new Refused(403, problem(403, detail)));
      const { asked, intro } = answerPrompts([]);

      await runLine(create, line);

      expect(asked).toEqual([]);
      expect(intro).not.toHaveBeenCalled();
      expect(operations()).toEqual(['listAccounts', 'createForm']);
      expect(output(console.error)).toContain(`${detail} (403)`);
      expect(formspree.forms).toEqual([]);
    });
  });

  it.each([
    ['--no-stdin', ['--no-stdin']],
    ['an empty --from', ['--from', '']],
  ])('still asks when %s gives nothing to read', async (_case, line) => {
    seed({});
    const { asked } = answerPrompts([]);

    await runLine(create, line);

    expect(asked).toEqual([NAME, PROJECT, ...CONTENTS]);
    expect(createdBody()).toEqual({ name: 'New Form', captcha: null });
  });
});

describe('forms update', () => {
  beforeEach(() => {
    formspree.forms = [form];
  });

  it('sends only what the flags name', async () => {
    await runLine(
      update,
      'xyzabcde --name Renamed --webhook https://hooks.example/formspree',
    );

    expect(formspree.calls).toEqual([
      {
        operation: 'updateForm',
        args: [
          'xyzabcde',
          {
            name: 'Renamed',
            actions: [
              { type: 'webhook', url: 'https://hooks.example/formspree' },
            ],
          },
        ],
      },
    ]);
    expect(formspree.forms[0]?.name).toBe('Renamed');
    // The id is in the rows under the line, as `get` shows it.
    expect(output(console.log)).toMatch(/^✔ Form updated: Renamed$/m);
    expect(output(console.log)).toMatch(/^ {2}ID {2,}form_2pn3z4prqzza1$/m);
  });

  it('refuses to send a change that changes nothing', async () => {
    await runLine(update, 'xyzabcde');

    expect(formspree.calls).toEqual([]);
    expect(output(console.error)).toContain('Nothing to change');
    expect(process.exitCode).toBe(2);
  });
});

describe('forms delete', () => {
  beforeEach(() => {
    formspree.forms = [form];
  });

  it('deletes with --yes', async () => {
    await runLine(del, 'xyzabcde --yes');

    expect(formspree.calls).toEqual([
      { operation: 'deleteForm', args: ['xyzabcde'] },
    ]);
    expect(formspree.forms).toEqual([]);
    expect(output(console.log)).toContain('Form deleted: xyzabcde');
    expect(process.exitCode).toBeUndefined();
  });

  it('deletes once the prompt is answered yes', async () => {
    setTTY(true);
    const { asked } = answerPrompts([true]);

    await runLine(del, 'xyzabcde');

    expect(asked).toEqual([
      {
        kind: 'confirm',
        message: 'Delete form xyzabcde and its submissions?',
      },
    ]);
    expect(operations()).toEqual(['deleteForm']);
    expect(formspree.forms).toEqual([]);
    expect(output(console.log)).toContain('Form deleted: xyzabcde');
  });

  describe('with no form named', () => {
    const PICKER = {
      kind: 'select',
      message: 'Form to delete',
      options: ['Contact form', 'Newsletter'],
    };

    beforeEach(() => {
      formspree.forms = [form, other];
      setTTY(true);
    });

    it('lists the forms to pick from, then asks before deleting', async () => {
      const { asked } = answerPrompts(['Newsletter', true]);

      await runLine(del);

      // The form's id is grayed in the question; the words are what count.
      expect(
        asked.map((question) => ({
          ...question,
          message: plain(question.message),
        })),
      ).toEqual([
        PICKER,
        {
          kind: 'confirm',
          message:
            'Delete form Newsletter (form_7kq4m7wvxh3c9) and its submissions?',
        },
      ]);
      expect(formspree.calls).toEqual([
        { operation: 'listForms', args: [] },
        { operation: 'deleteForm', args: ['form_7kq4m7wvxh3c9'] },
      ]);
      expect(formspree.forms).toEqual([form]);
      expect(output(console.log)).toContain(
        'Form deleted: Newsletter (form_7kq4m7wvxh3c9)',
      );
      // One question and a confirmation aren't a form: no banner.
      expect(bannerAt(output(console.error).split('\n'))).toBe(-1);
    });

    it('reports why the forms could not be listed, and deletes nothing', async () => {
      formspree.fail(
        'listForms',
        new Refused(403, problem(403, 'This key lacks project.forms:read.')),
      );
      const { asked } = answerPrompts([]);

      await runLine(del);

      expect(asked).toEqual([]);
      expect(operations()).toEqual(['listForms']);
      expect(output(console.error)).toContain(
        'This key lacks project.forms:read. (403)',
      );
      expect(process.exitCode).toBe(1);
    });

    it('says how to find the id when --json gets none', async () => {
      await runLine(del, '--json');

      expect(JSON.parse(output(console.log)).next_steps).toEqual([
        {
          step: 'list_forms',
          detail: 'List the forms to find the one to delete, by its id.',
          command: 'formspree forms list --json',
        },
      ]);
    });
  });

  it('reports a form that is not there', async () => {
    await runLine(del, 'form_2pn3z4prqzzzz --yes');

    expect(output(console.error)).toContain(notFound.form.detail);
    expect(output(console.log)).not.toContain('Form deleted');
    expect(formspree.forms).toEqual([form]);
    expect(process.exitCode).toBe(3);
  });
});

describe('forms validate', () => {
  const invalid = {
    valid: false,
    errors: [
      { field: 'email', message: 'Should be an email', code: 'TYPE_EMAIL' },
    ],
  };

  beforeEach(() => {
    formspree.forms = [form];
  });

  it('builds the submission from the name=value pairs', async () => {
    await runLine(
      validate,
      'xyzabcde email=ada@example.com message=a=b tag=1 tag=2 empty=',
    );

    expect(formspree.calls).toEqual([
      {
        operation: 'validateSubmission',
        args: [
          'xyzabcde',
          {
            email: 'ada@example.com',
            message: 'a=b',
            tag: ['1', '2'],
            empty: '',
          },
        ],
      },
    ]);
    expect(output(console.log)).toContain('The submission is valid');
    expect(process.exitCode).toBeUndefined();
  });

  it('lists the errors and fails when the submission is not valid', async () => {
    formspree.validation = invalid;

    await runLine(validate, 'xyzabcde email=nope');

    const shown = output(console.error);
    expect(shown).toContain('The submission is not valid');
    expect(shown).toContain('email: Should be an email');
    expect(process.exitCode).toBe(1);
  });

  it('prints the result as JSON with --json, and still fails', async () => {
    formspree.validation = invalid;

    await runLine(validate, 'xyzabcde --json');

    expect(JSON.parse(output(console.log))).toEqual(
      formspree.answered('validateSubmission'),
    );
    expect(process.exitCode).toBe(1);
  });

  it('takes the submission from --from, with pairs set over it', async () => {
    const from = jsonFile({ email: 'file@example.com', age: 30 });

    await runLine(validate, [
      'xyzabcde',
      '--from',
      from,
      'email=pair@example.com',
    ]);

    expect(formspree.sent('validateSubmission')[0]?.[1]).toEqual({
      email: 'pair@example.com',
      age: 30,
    });
  });

  it('sends a field named like an Object.prototype member as it was given', async () => {
    await runLine(
      validate,
      'xyzabcde constructor=x toString=y __proto__=z hasOwnProperty=1 hasOwnProperty=2',
    );

    expect(JSON.stringify(formspree.sent('validateSubmission')[0]?.[1])).toBe(
      JSON.stringify({
        constructor: 'x',
        toString: 'y',
        ['__proto__']: 'z',
        hasOwnProperty: ['1', '2'],
      }),
    );
  });

  it.each(['email', '=value'])('refuses the pair "%s"', async (pair) => {
    await runLine(validate, ['xyzabcde', pair]);

    expect(formspree.calls).toEqual([]);
    expect(output(console.error)).toContain('is not a name=value pair');
    expect(process.exitCode).toBe(2);
  });

  it('reports a form that is not there', async () => {
    await runLine(validate, 'form_2pn3z4prqzzzz');

    expect(output(console.error)).toContain(notFound.form.detail);
    expect(process.exitCode).toBe(3);
  });

  it("refuses an id that can't be a form's, and says how to list them", async () => {
    const { framed } = answerPrompts();

    await runLine(validate, 'nope');

    // The API checks an id's shape before it looks the id up.
    expect(output(console.error)).toContain(
      'form_id: That is not a form id. form_id must be a form id, like form_2pn3z4prqzza1.',
    );
    expect(framed.map(({ message }) => message)).toEqual([
      ['- List the forms that you can use', '  formspree forms list'].join(
        '\n',
      ),
    ]);
    expect(formspree.sent('validateSubmission')).toHaveLength(1);
    expect(process.exitCode).toBe(1);
  });

  it('says which kind of id it was given in place of a project id', async () => {
    await runLine(validate, 'proj_2pn3r0jq7zz0t');

    expect(output(console.error)).toContain(
      'form_id: That is a project id. form_id must be a form id, like form_2pn3z4prqzza1.',
    );
    expect(process.exitCode).toBe(1);
  });
});
