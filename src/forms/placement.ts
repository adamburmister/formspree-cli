import type { Option } from '@clack/prompts';
import type { Argv } from 'yargs';
import * as accounts from '../accounts.ts';
import type { Parsed } from '../command.ts';
import { optional } from '../formspree.ts';
import type { Formspree } from '../formspree.ts';
import * as projects from '../projects.ts';
import * as prompt from '../prompt.ts';
import type { Prompts } from '../prompt.ts';
import type {
  Account,
  CreateFormBody,
  Credential,
  FormBody,
  Project,
} from '../types.ts';

/**
 * The options that say where a new form goes, its placement (see
 * CONTEXT.md): its project, by id or by name, and its account.
 */
const OPTIONS = {
  project: {
    type: 'string',
    describe: 'The project to create it in, by its id',
  },
  'project-name': {
    type: 'string',
    describe:
      'The project to create it in, by name. Made if missing. Without either, the form lands in "Default Project"',
  },
  account: {
    type: 'string',
    describe:
      'The account to create it on, by its acct_ id. Needed only when you can use several',
  },
} as const;

/** What the placement options parse to, under the names a handler reads. */
export type Placement = Parsed<typeof OPTIONS>;

/** The placement options. A project by id already has its account. */
export const options = <T>(yargs: Argv<T>) =>
  yargs.options(OPTIONS).conflicts('project', ['project-name', 'account']);

/** The fields of a create's body that say where the form goes. */
type Fields = Omit<CreateFormBody, keyof FormBody>;

/**
 * The body field that each placement option sets. Typed by the options, so
 * an option with no entry here does not compile. The entries run in this
 * order, so it is the order of the fields in the body.
 */
const FIELDS: { [K in keyof Placement]-?: keyof Fields } = {
  project: 'project_id',
  projectName: 'project',
  account: 'account_id',
};

const NAMES = Object.keys(FIELDS) as (keyof Placement)[];

/** The body fields for the placement options that were given. */
export const body = (placement: Placement): Fields => {
  const fields: Fields = {};
  for (const name of NAMES) {
    const value = placement[name];
    if (value !== undefined) fields[FIELDS[name]] = value;
  }
  return fields;
};

/** Whether the command line said which project, by its id or name. */
const projectGiven = (placement: Placement): boolean =>
  placement.project !== undefined || placement.projectName !== undefined;

/** What the placement questions choose from. */
export interface Choices {
  accounts: readonly Account[];
  projects: readonly Project[];
  /** What the credential can do, which decides what is offered. */
  credential: Credential | undefined;
}

/**
 * What the placement questions choose from: the accounts, and the
 * projects unless the command line named one. The projects are only for
 * the project question, so a login that can't list them can still name
 * one.
 *
 * Resolves with null when the server would refuse the form whatever the
 * answers are. Nothing is asked then, and the refusal says why. That is
 * when the credential can't create a form, and for a key that is limited
 * to one project:
 *
 * - with --project-name, because the API takes that project only by its
 *   id.
 * - with --account, unless the project is seen to be in that account. The
 *   form is not put in the key's project against --account.
 */
export const choices = async (
  placement: Placement,
  formspree: Formspree,
): Promise<Choices | null> => {
  const { accounts: listed, credential } = await formspree.listAccounts();
  const named = placement.projectName !== undefined;
  if (!accounts.createsForms(credential) || (credential?.project_id && named)) {
    return null;
  }

  const found = projectGiven(placement)
    ? null
    : await optional(formspree.listProjects());
  const projects = found?.projects ?? [];
  if (
    credential?.project_id &&
    placement.account !== undefined &&
    !projects.some((project) => project.account_id === placement.account)
  ) {
    return null;
  }

  return { accounts: listed, projects, credential };
};

const DEFAULT_PROJECT_NAME = 'Default Project';

/** What the project question shows of a project. */
type Offered = Pick<Project, 'id' | 'name'>;

/** Where a form can go, as the project question resolves. */
type ProjectChoice =
  | { kind: 'existing'; id: string }
  | { kind: 'default' }
  | { kind: 'new' };

/**
 * Asks which project a form goes into: one of `offered`, the default
 * project, or a new one. The default project is the one the API uses when
 * none is named, made if it's missing, so it's only offered on its own
 * when it isn't among those.
 *
 * Only what the credential can use is offered. A key that is limited to
 * one project gets `offered` alone. A new project needs projects:write.
 * The API makes a missing default project without that scope.
 */
const pickProject = (
  p: Prompts,
  offered: readonly Offered[],
  credential: Credential | undefined,
): Promise<ProjectChoice> => {
  const options: Option<ProjectChoice>[] = offered.map((project) => ({
    value: { kind: 'existing', id: project.id },
    label: projects.title(project),
    hint: project.id,
  }));
  // The cursor starts on an option by identity, so it's given the very
  // value the list holds.
  let initialValue = options.find(
    (option) => option.label === DEFAULT_PROJECT_NAME,
  )?.value;

  if (!initialValue && !credential?.project_id) {
    initialValue = { kind: 'default' };
    options.push({
      value: initialValue,
      label: DEFAULT_PROJECT_NAME,
      hint: 'made if missing',
    });
  }
  if (accounts.createsProjects(credential)) {
    options.push({ value: { kind: 'new' }, label: 'New project…' });
  }

  // Without an initial value the cursor starts on the first option.
  return p.select<ProjectChoice>({
    message: 'Project',
    options,
    ...(initialValue && { initialValue }),
  });
};

const nameRequired = (value: string | undefined): string | undefined =>
  prompt.entered(value) ? undefined : 'Give it a name';

/**
 * Asks where a form goes: its project, then its account. The account is
 * asked for only when there are several, and the form isn't going into a
 * project that already exists. Each is asked for only when the command
 * line didn't give it. Resolves with the answers under the options'
 * names. `account` is set to undefined to drop an --account that the
 * picked project replaces.
 */
export const ask = async (
  p: Prompts,
  known: Placement & Choices,
): Promise<Placement> => {
  const answers: Placement = {};

  // With --account, only that account's projects are a choice.
  const listed =
    known.account === undefined
      ? known.projects
      : known.projects.filter(
          (project) => project.account_id === known.account,
        );
  // A key that is limited to one project can put the form nowhere else.
  // Without projects:read the project is not listed, and it is still the
  // one choice, so the question shows it by its id.
  const only = known.credential?.project_id;
  const offered: readonly Offered[] =
    only && !listed.length
      ? [{ id: only, name: "This API key's project" }]
      : listed;

  if (projectGiven(known)) {
    // The command line already said where the form goes.
  } else if (offered.length || !accounts.createsProjects(known.credential)) {
    // With nothing listed and no way to make a project, the default
    // project is the one choice. A name typed in its place would be
    // refused unless a project has it.
    const picked = await pickProject(p, offered, known.credential);

    if (picked.kind === 'new') {
      answers.projectName = prompt.entered(
        await p.text({
          message: 'Project name',
          validate: nameRequired,
        }),
      );
    } else if (picked.kind === 'existing') {
      answers.project = picked.id;
    }
  } else {
    // No defaultValue: naming the default project needs more access than
    // leaving it to the API.
    answers.projectName = prompt.entered(
      await p.text({
        message: 'Project name',
        placeholder: DEFAULT_PROJECT_NAME,
      }),
    );
  }

  // The API takes a project or an account, and the project has one.
  if (answers.project !== undefined && known.account !== undefined) {
    answers.account = undefined;
  }

  // An existing project already has an account; anything else needs one.
  const intoExisting =
    known.project !== undefined || answers.project !== undefined;
  if (
    known.accounts.length > 1 &&
    !intoExisting &&
    known.account === undefined
  ) {
    answers.account = await accounts.pick(p, known.accounts);
  }

  return answers;
};
