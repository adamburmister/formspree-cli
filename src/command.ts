import type {
  ArgumentsCamelCase,
  Argv,
  CommandModule,
  InferredOptionTypes,
  Options as Option,
} from 'yargs';

/** A function that declares a command's options on yargs. */
type Builder = (yargs: Argv) => Argv<unknown>;

/** The options a builder declares, as yargs types them. */
type Options<B extends Builder> =
  ReturnType<B> extends Argv<infer T> ? T : never;

/**
 * What a command's handler is given: the options its builder declares,
 * with a camelCase name beside each hyphenated one.
 */
export type Args<B extends Builder> = ArgumentsCamelCase<Options<B>>;

/** `form-key` as `formKey`: the name yargs also gives an option. */
type Camel<S extends string> = S extends `${infer Head}-${infer Tail}`
  ? `${Head}${Capitalize<Camel<Tail>>}`
  : S;

/**
 * What a table of options parses to, under the names a handler reads.
 * Each is undefined when the command line didn't give it.
 */
export type Parsed<O extends Record<string, Option>> = {
  [
    K in keyof InferredOptionTypes<O> & string as Camel<K>
  ]?: InferredOptionTypes<O>[K];
};

/** A command, with its handler's arguments taken from its builder. */
export type Command<B extends Builder> = CommandModule<object, Options<B>>;

/**
 * A command's builder, with examples added to the end of its help. Each
 * is a command line and what it does; `$0` stands for `formspree`. Help
 * is where an agent, which remembers nothing between runs, learns a
 * command, so every command has some.
 */
export const withExamples =
  <B extends (yargs: Argv) => Argv>(
    builder: B,
    examples: ReadonlyArray<readonly [command: string, description: string]>,
  ) =>
  (yargs: Argv): ReturnType<B> =>
    builder(yargs).example(
      examples.map(([command, description]) => [command, description]),
    ) as ReturnType<B>;
