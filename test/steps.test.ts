import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vite-plus/test';
import { answerPrompts } from './helpers/clack.ts';
import { muteConsole } from './helpers/oauth.ts';
import { print } from '../src/steps.ts';
import type { NextStep } from '../src/types.ts';

vi.mock('@clack/prompts', () => import('./helpers/clack.ts'));

// An agent's step. The CLI shows none of the API's words for it, only its
// own command.
const agentStep = (step: string): NextStep => ({
  step,
  title: 'List what you can use',
  actor: 'agent',
  detail: 'The list shows every id that you can use.',
});

const verify: NextStep = {
  step: 'verify_email',
  title: 'Verify the notification address',
  actor: 'user',
  detail:
    'Click the verification link that we sent to team@acme.example. To send the link again, go to Linked Emails in your account settings. We do not email submissions to an address until you verify it.',
  url: 'https://formspree.io/account',
};

/** How the box shows `verify`. */
const VERIFY = [
  '- Verify the notification address',
  `  ${verify.detail}`,
  '  https://formspree.io/account',
];

beforeEach(muteConsole);

afterEach(() => {
  vi.restoreAllMocks();
});

/** What the box says, or undefined when no box was drawn. */
const boxed = (framed: { message: string }[]): string | undefined =>
  framed[0]?.message;

describe('print', () => {
  it.each([
    [
      'request_scope',
      ['- Log in again to approve the missing access', '  formspree login'],
    ],
    [
      'list_resources',
      [
        '- List the projects and forms that you can use',
        '  formspree projects list',
        '  formspree forms list',
      ],
    ],
    [
      'list_accounts',
      ['- List the accounts that you can use', '  formspree whoami'],
    ],
    [
      'list_projects',
      ['- List the projects that you can use', '  formspree projects list'],
    ],
    [
      'list_forms',
      ['- List the forms that you can use', '  formspree forms list'],
    ],
    [
      'list_submissions',
      ["- List the form's submissions", '  formspree submissions list <form>'],
    ],
    [
      'create_form',
      [
        '- Add a form to the project',
        '  formspree forms create --project <project>',
      ],
    ],
  ])("says the agent's step %s as a CLI command", (step, lines) => {
    const { framed } = answerPrompts();

    print([agentStep(step)]);

    expect(boxed(framed)).toBe(lines.join('\n'));
  });

  it('names the project that the response is about', () => {
    const { framed } = answerPrompts();

    print([agentStep('create_form')], {
      project: 'proj_2pn3r0jq7zz0t',
    });

    expect(boxed(framed)).toBe(
      [
        '- Add a form to the project',
        '  formspree forms create --project proj_2pn3r0jq7zz0t',
      ].join('\n'),
    );
  });

  it('adds a --key placeholder to each command after --key', () => {
    const { framed } = answerPrompts();

    print([agentStep('list_resources'), verify], { withKey: true });

    expect(boxed(framed)).toBe(
      [
        '- List the projects and forms that you can use',
        '  formspree projects list --key <key>',
        '  formspree forms list --key <key>',
        ...VERIFY,
      ].join('\n'),
    );
  });

  it("shows a user's step as the API wrote it, with its page", () => {
    const { framed } = answerPrompts();

    print([verify]);

    expect(boxed(framed)).toBe(VERIFY.join('\n'));
  });

  // list_templates has no command yet. constructor is a property that
  // every object has.
  it.each(['list_templates', 'constructor'])(
    "leaves out the agent's step %s, which the CLI has no command for",
    (step) => {
      const { framed } = answerPrompts();

      print([agentStep(step), verify]);

      expect(boxed(framed)).toBe(VERIFY.join('\n'));
    },
  );

  it('draws no box when no step is left to show', () => {
    const { framed } = answerPrompts();

    print([agentStep('wire_endpoint')]);
    print(undefined);

    expect(framed).toEqual([]);
    expect(console.log).not.toHaveBeenCalled();
  });

  it("keeps the API's order, and goes to stderr with an error", () => {
    const { framed } = answerPrompts();

    print([agentStep('list_projects'), verify], { stderr: true });

    expect(framed).toEqual([
      {
        kind: 'box',
        title: 'Next steps',
        message: [
          '- List the projects that you can use',
          '  formspree projects list',
          ...VERIFY,
        ].join('\n'),
        stderr: true,
        guide: false,
      },
    ]);
    expect(console.log).not.toHaveBeenCalled();
  });
});
