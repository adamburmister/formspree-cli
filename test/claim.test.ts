import { describe, expect, it } from 'vitest';
import { link, MAX_QUERY } from '../src/claim.ts';
import type { CreateFormBody } from '../src/types.ts';

const ENDPOINT = 'https://formspree.io';

/** The link for a form, which a test expects to be built. */
const url = (form: CreateFormBody, endpoint = ENDPOINT): string => {
  const result = link(endpoint, form);
  if (!('url' in result)) throw new Error(result.problem);
  return result.url;
};

/** Why a form can't be put in a link. */
const problem = (form: CreateFormBody): string => {
  const result = link(ENDPOINT, form);
  if (!('problem' in result)) throw new Error(`Built ${result.url}`);
  return result.problem;
};

describe('claim link', () => {
  it('holds a form as flat params', () => {
    expect(
      url({
        name: 'Contact',
        project: 'Site',
        fields: {
          email: { type: 'email', required: true },
          age: { type: 'numeric', min: 18, max: 120 },
        },
        actions: [
          { type: 'email', to: ['a@example.com', 'b@example.com'] },
          { type: 'webhook', url: 'https://example.com/hook' },
          { app: 'slack' },
        ],
        captcha: { type: 'recaptcha' },
      }),
    ).toBe(
      'https://formspree.io/claim?name=Contact&project=Site' +
        '&field.email=email,required&field.age=numeric,min:18,max:120' +
        '&action.email=a@example.com,b@example.com' +
        '&action.webhook=https://example.com/hook&action.slack' +
        '&captcha=recaptcha',
    );
  });

  it('is built for the endpoint it is given', () => {
    expect(url({}, 'http://127.0.0.1:3000')).toBe(
      'http://127.0.0.1:3000/claim?name=New+Form',
    );
  });

  it('encodes & = # + and spaces, and leaves , : / @ as they are', () => {
    expect(url({ name: 'A & B = C # D+E F, G: H/I @J' })).toBe(
      'https://formspree.io/claim?name=A+%26+B+%3D+C+%23+D%2BE+F,+G:+H/I+@J',
    );
  });

  it('encodes a param key', () => {
    expect(url({ fields: { 'a b&c': {} } })).toBe(
      'https://formspree.io/claim?name=New+Form&field.a+b%26c=text',
    );
  });

  it('makes a field with no type text', () => {
    expect(
      url({ fields: { message: { required: true, maxlength: 2000 } } }),
    ).toBe(
      'https://formspree.io/claim?name=New+Form&field.message=text,required,maxlength:2000',
    );
  });

  it('writes a rule set to false, or to null, as no rule', () => {
    expect(
      url({
        fields: { email: { type: 'email', required: false } },
      }),
    ).toBe('https://formspree.io/claim?name=New+Form&field.email=email');
  });

  it('joins accept with semicolons, since commas split the rules', () => {
    expect(
      url({
        fields: {
          resume: { type: 'file', accept: ['application/pdf', 'image/png'] },
        },
      }),
    ).toBe(
      'https://formspree.io/claim?name=New+Form&field.resume=file,accept:application/pdf%3Bimage/png',
    );
  });

  it('writes an app as a bare param', () => {
    expect(url({ actions: [{ app: 'discord' }, { app: 'linear' }] })).toBe(
      'https://formspree.io/claim?name=New+Form&action.discord&action.linear',
    );
  });

  it('writes an autoresponse as a param for each of its settings', () => {
    expect(
      url({
        actions: [
          {
            type: 'autoresponse',
            fromName: 'Support Team',
            subject: 'Thanks',
            message: 'We got it',
          },
        ],
      }),
    ).toBe(
      'https://formspree.io/claim?name=New+Form' +
        '&action.autoresponse.fromName=Support+Team' +
        '&action.autoresponse.subject=Thanks' +
        '&action.autoresponse.message=We+got+it',
    );
  });

  it('leaves out reCAPTCHA that is off', () => {
    expect(url({ captcha: null })).toBe(
      'https://formspree.io/claim?name=New+Form',
    );
  });

  it.each([[undefined], ['']])(
    'names a form %j as the questions do',
    (name) => {
      const form: CreateFormBody = name === undefined ? {} : { name };
      expect(url(form)).toBe('https://formspree.io/claim?name=New+Form');
    },
  );

  it.each([
    ['a form key', { key: 'contact' }],
    ['a redirect', { redirect: 'https://example.com/thanks' }],
    ['a project id', { project_id: 'proj_2pn3r0jq7zz0t' }],
    ['an account id', { account_id: 'acct_7d3f9a2c8e1b4f6a0c55' }],
  ])('refuses %s, which it cannot carry', (what, form) => {
    expect(problem(form)).toBe(`A claim link can't carry ${what}`);
  });

  it('names every one it cannot carry', () => {
    expect(
      problem({ key: 'contact', redirect: 'https://example.com', name: 'X' }),
    ).toBe("A claim link can't carry a form key or a redirect");
    expect(
      problem({
        key: 'contact',
        redirect: 'https://example.com',
        project_id: 'proj_x',
      }),
    ).toBe("A claim link can't carry a form key, a redirect or a project id");
  });

  it('refuses a key it does not know, by its name', () => {
    expect(problem({ branding: 'off' } as CreateFormBody)).toBe(
      "A claim link can't carry branding",
    );
  });

  it('ignores a key that is undefined', () => {
    expect(url({ key: undefined, redirect: undefined })).toBe(
      'https://formspree.io/claim?name=New+Form',
    );
  });

  it('refuses fields and actions that are not shaped as the API takes them', () => {
    expect(problem({ fields: 'email' } as unknown as CreateFormBody)).toBe(
      "A claim link can't carry fields",
    );
    expect(
      problem({ fields: { email: 'required' } } as unknown as CreateFormBody),
    ).toBe("A claim link can't carry fields.email");
    expect(problem({ actions: 'slack' } as unknown as CreateFormBody)).toBe(
      "A claim link can't carry actions",
    );
  });

  it('refuses an action of a kind it does not know', () => {
    expect(
      problem({
        actions: [
          { app: 'slack' },
          { type: 'sms' },
        ] as CreateFormBody['actions'],
      }),
    ).toBe("A claim link can't carry actions.1");
  });

  describe('length', () => {
    // `name=` takes five of the query's bytes.
    const named = (bytes: number): CreateFormBody => ({
      name: 'a'.repeat(bytes - 5),
    });

    it(`holds a query of ${MAX_QUERY} bytes`, () => {
      expect(url(named(MAX_QUERY)).split('?')[1]).toHaveLength(MAX_QUERY);
    });

    it(`refuses a query of ${MAX_QUERY + 1} bytes`, () => {
      expect(problem(named(MAX_QUERY + 1))).toBe(
        `The claim link would be ${MAX_QUERY + 1} bytes long, over the ${MAX_QUERY} Formspree takes`,
      );
    });

    it('counts the query as it is encoded', () => {
      // Each & is three bytes once it's written as %26.
      expect(problem({ name: '&'.repeat(1400) })).toContain(
        `would be ${5 + 1400 * 3} bytes`,
      );
    });
  });
});
