/**
 * The /api/v1 bodies the CLI reads and sends, under the names the CLI
 * calls them by. They are the server's schemas, as src/formspree/spec
 * generates them from its OpenAPI document. Two differ from the document
 * on purpose: a form's `id`, and `Problem`. Each says why.
 */
import type * as spec from './formspree/spec/types.gen.ts';

export type {
  Account,
  AccountsResponse,
  Captcha,
  ExportResponse,
  FieldError,
  FieldRules,
  FormAction,
  NextStep,
  Project,
  ProjectResponse,
  ProjectsResponse,
  StepOperation,
  Submission,
  SubmissionError,
  SubmissionResponse,
  SubmissionsResponse,
  ValidationResult,
} from './formspree/spec/types.gen.ts';

/**
 * A form's `id`, which the document leaves optional: the server doesn't
 * send it to a partner's OAuth token. The CLI's login and an API key
 * always get it, and the CLI refers to a form by it.
 */
interface Identified {
  /** The form's id, `form_…`: the one to refer to it by on the API. */
  id: string;
}

/** A form as the list returns it. */
export type FormSummary = spec.Form & Identified;

/** A form as get, create and update return it. */
export type FormDetail = spec.FormDetail & Identified;

export type FormsResponse = Omit<spec.FormsResponse, 'forms'> & {
  forms: FormSummary[];
};

export type FormResponse = Omit<spec.FormResponse, 'form'> & {
  form: FormDetail;
};

/**
 * An RFC 9457 problem. The document requires most of its fields, but the
 * CLI reads whatever a refusal came with, unchecked: a few older errors
 * are only `{ ok: false, error }`, and a proxy's answer is no problem at
 * all. So every field is optional.
 */
export type Problem = Partial<spec.Problem>;

export type ActionStatus = spec.FormAction['status'];

export type FieldType = NonNullable<spec.FieldRules['type']>;

/** An action as a create or update sends it. */
export type ActionInput = NonNullable<spec.UpdateForm['actions']>[number];

/**
 * What a create and an update both send: the formspree.json form schema,
 * plus redirect. Only an update can send a null name, and the CLI never
 * does.
 */
export type FormBody = Omit<spec.UpdateForm, 'name'> &
  Pick<spec.CreateForm, 'name'>;

export type CreateFormBody = spec.CreateForm;

export type CreateProjectBody = spec.CreateProject;

export type ExportFormat = NonNullable<spec.CreateExport['format']>;

/** A file of a form's submissions, made in the background. */
export type SubmissionExport = spec.Export;
