import type { Prompts } from './prompt.ts';
import type { Account, Credential } from './types.ts';

/**
 * What the list of accounts says of the credential that asked: its scopes,
 * and the one project or form that an API key is limited to. The server
 * leaves it out for a partner or legacy OAuth token. Nothing is ruled out
 * then: the request itself finds what the token can do.
 */
type Access = Credential | undefined;

/**
 * Whether the credential can create a project. A key that is limited to
 * one project or one form can't, whatever its scopes are.
 */
export const createsProjects = (access: Access): boolean =>
  !access ||
  (!access.project_id &&
    !access.form_id &&
    access.scopes.includes('projects:write'));

/**
 * Whether the credential can create a form. A key that is limited to one
 * form can't. One that is limited to a project can, in that project.
 */
export const createsForms = (access: Access): boolean =>
  !access || (!access.form_id && access.scopes.includes('project.forms:write'));

/** An account's name, as the lists show it. */
export const name = (account: Account): string =>
  account.name || 'Personal account';

/**
 * Asks which account a create lands on. A create has to name one when the
 * login or key covers several, so there's no skipping it. Resolves with
 * the account's id.
 */
export const pick = (
  p: Prompts,
  accounts: readonly Account[],
): Promise<string> =>
  p.select({
    message: 'Account',
    options: accounts.map((account) => ({
      value: account.id,
      label: name(account),
      hint: `${account.kind}, ${account.id}`,
    })),
  });
