import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { answerPrompts } from './helpers/clack.ts';
import { print } from '../src/steps.ts';
import type { NextStep } from '../src/types.ts';

vi.mock('@clack/prompts', () => import('./helpers/clack.ts'));

// An agent's step, as the server's step registry words it. The CLI shows
// none of the API's words for it, only its own command.
const agentStep = (step: string, title: string): NextStep => ({
  step,
  title,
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

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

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
      'Ask the user for more access',
      ['- Log in again to approve the missing access', '  formspree login'],
    ],
    [
      'list_resources',
      'List what this API key can use',
      [
        '- List the projects and forms that you can use',
        '  formspree projects list',
        '  formspree forms list',
      ],
    ],
    [
      'list_accounts',
      'List the accounts that this API key can use',
      ['- List the accounts that you can use', '  formspree whoami'],
    ],
    [
      'list_projects',
      'List the projects that this API key can use',
      ['- List the projects that you can use', '  formspree projects list'],
    ],
    [
      'list_forms',
      'List the forms that this API key can use',
      ['- List the forms that you can use', '  formspree forms list'],
    ],
    [
      'list_submissions',
      "List the form's submissions",
      ["- List the form's submissions", '  formspree submissions list <form>'],
    ],
    [
      'create_form',
      'Add a form to the project',
      [
        '- Add a form to the project',
        '  formspree forms create --project <project>',
      ],
    ],
  ])("says the agent's step %s as a CLI command", (step, title, lines) => {
    const { framed } = answerPrompts();

    print([agentStep(step, title)]);

    expect(boxed(framed)).toBe(lines.join('\n'));
  });

  it('names the project that the response is about', () => {
    const { framed } = answerPrompts();

    print([agentStep('create_form', 'Add a form to the project')], {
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

    print(
      [agentStep('list_resources', 'List what this API key can use'), verify],
      { withKey: true },
    );

    expect(boxed(framed)).toBe(
      [
        '- List the projects and forms that you can use',
        '  formspree projects list --key <key>',
        '  formspree forms list --key <key>',
        '- Verify the notification address',
        `  ${verify.detail}`,
        '  https://formspree.io/account',
      ].join('\n'),
    );
  });

  it("shows a user's step as the API wrote it, with its page", () => {
    const { framed } = answerPrompts();

    print([verify]);

    expect(boxed(framed)).toBe(
      [
        '- Verify the notification address',
        `  ${verify.detail}`,
        '  https://formspree.io/account',
      ].join('\n'),
    );
  });

  it("leaves out an agent's step that the CLI has no command for", () => {
    const { framed } = answerPrompts();

    print([
      agentStep('list_templates', "List the project's templates"),
      verify,
    ]);

    expect(boxed(framed)).toBe(
      [
        '- Verify the notification address',
        `  ${verify.detail}`,
        '  https://formspree.io/account',
      ].join('\n'),
    );
    expect(boxed(framed)).not.toContain('templates');
  });

  it('leaves out a step whose id names a property every object has', () => {
    const { framed } = answerPrompts();

    print([agentStep('constructor', 'Build something'), verify]);

    expect(boxed(framed)).toBe(
      [
        '- Verify the notification address',
        `  ${verify.detail}`,
        '  https://formspree.io/account',
      ].join('\n'),
    );
  });

  it('draws no box when no step is left to show', () => {
    const { framed } = answerPrompts();

    print([agentStep('wire_endpoint', 'Connect your form to its endpoint')]);
    print(undefined);

    expect(framed).toEqual([]);
    expect(console.log).not.toHaveBeenCalled();
  });

  it("keeps the API's order, and goes to stderr with an error", () => {
    const { framed } = answerPrompts();

    print(
      [
        agentStep(
          'list_projects',
          'List the projects that this API key can use',
        ),
        verify,
      ],
      { stderr: true },
    );

    expect(framed).toEqual([
      {
        kind: 'box',
        title: 'Next steps',
        message: [
          '- List the projects that you can use',
          '  formspree projects list',
          '- Verify the notification address',
          `  ${verify.detail}`,
          '  https://formspree.io/account',
        ].join('\n'),
        stderr: true,
        guide: false,
      },
    ]);
    expect(console.log).not.toHaveBeenCalled();
  });
});
