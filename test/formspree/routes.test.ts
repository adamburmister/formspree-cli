import { describe, expect, it } from 'vite-plus/test';
import { request } from '../../src/formspree/routes.ts';

// The method, the path and the names a request may use come from the API
// document, and the compiler holds each route to them. These tests cover
// what the compiler can't: the routes that change an argument on its way.

describe('a route', () => {
  it("takes its method and path from the API document, under the API's root", () => {
    expect(request('listAccounts')).toEqual({
      method: 'get',
      path: '/api/v1/accounts',
      anonymous: false,
      idempotent: false,
      empty: false,
    });
  });

  it('puts an id in the path, encoded', () => {
    expect(request('getForm', 'form_1').path).toBe('/api/v1/forms/form_1');
    expect(request('getProject', '../forms?x=1').path).toBe(
      '/api/v1/projects/..%2Fforms%3Fx%3D1',
    );
  });

  // The path without the id is another route: the one for the whole list.
  it.each([
    ['getProject', 'project', () => request('getProject', '')],
    ['deleteProject', 'project', () => request('deleteProject', '')],
    ['updateForm', 'form', () => request('updateForm', '', {})],
    ['deleteForm', 'form', () => request('deleteForm', '')],
    ['deleteSubmission', 'submission', () => request('deleteSubmission', '')],
    ['getExport', 'export', () => request('getExport', '')],
  ])('%s refuses an empty id', (_, noun, send) => {
    expect(send).toThrow(`The ${noun} id is empty`);
  });

  // A URL reads "." and ".." as "this folder" and "the folder above", so
  // either one as an id would name the list's route, or the API's root.
  it.each(['.', '..'])('refuses %j as an id', (id) => {
    expect(() => request('getProject', id)).toThrow(
      `"${id}" is not a project id`,
    );
    expect(() => request('deleteForm', id)).toThrow(`"${id}" is not a form id`);
  });

  it('sends a body as the command gave it', () => {
    const body = { name: 'Contact', project_id: 'proj_1' };

    expect(request('updateForm', 'form_1', body)).toMatchObject({
      method: 'patch',
      path: '/api/v1/forms/form_1',
      body,
    });
  });

  it('says which request takes no credential', () => {
    const sent = request('validateSubmission', 'xyzabcde', { email: 'a@b.c' });

    expect(sent).toEqual({
      method: 'post',
      path: '/api/v1/forms/xyzabcde/validate',
      body: { email: 'a@b.c' },
      anonymous: true,
      idempotent: false,
      empty: false,
    });
  });

  it('says which answer has no body', () => {
    expect(request('deleteForm', 'form_1')).toEqual({
      method: 'delete',
      path: '/api/v1/forms/form_1',
      anonymous: false,
      idempotent: false,
      empty: true,
    });
  });
});

describe('the lists', () => {
  it('ask for every project, or for one account’s', () => {
    expect(request('listProjects').query).toBeUndefined();
    expect(request('listProjects', {}).query).toBeUndefined();
    expect(request('listProjects', { account: 'acct_1' }).query).toEqual({
      account_id: 'acct_1',
    });
  });

  it('ask for every form, or for one project’s', () => {
    expect(request('listForms').query).toBeUndefined();
    expect(request('listForms', { project: 'proj_1' }).query).toEqual({
      project_id: 'proj_1',
    });
  });

  it('leave out a filter that is empty', () => {
    expect(request('listProjects', { account: '' }).query).toBeUndefined();
    expect(request('listForms', { project: '' }).query).toBeUndefined();
  });
});

describe('listSubmissions', () => {
  it('asks for a first page, with content', () => {
    const sent = request('listSubmissions', {
      form: 'form_1',
      limit: 20,
      content: true,
    });

    expect(sent.query).toEqual({ form_id: 'form_1', limit: 20 });
  });

  it('asks for a later page without content, in a date window', () => {
    const sent = request('listSubmissions', {
      form: 'form_1',
      limit: 5,
      cursor: 'c2',
      content: false,
      after: new Date('2026-12-01T00:00:00Z'),
      before: new Date('2026-12-08T00:00:00Z'),
    });

    expect(sent.query).toEqual({
      form_id: 'form_1',
      limit: 5,
      cursor: 'c2',
      exclude: 'content',
      created_after: '2026-12-01T00:00:00.000Z',
      created_before: '2026-12-08T00:00:00.000Z',
    });
  });

  it('leaves out an empty cursor', () => {
    const sent = request('listSubmissions', {
      form: 'form_1',
      limit: 20,
      cursor: '',
      content: true,
    });

    expect(sent.query).not.toHaveProperty('cursor');
  });
});

describe('the requests that can be repeated', () => {
  it('names the form to export as the API does', () => {
    const sent = request('exportSubmissions', {
      form: 'form_1',
      format: 'csv',
    });

    expect(sent).toEqual({
      method: 'post',
      path: '/api/v1/exports',
      body: { form_id: 'form_1', format: 'csv' },
      anonymous: false,
      idempotent: true,
      empty: false,
    });
  });

  it.each([
    [
      'createProject',
      () => request('createProject', {}, { idempotencyKey: 'k1' }),
    ],
    ['createForm', () => request('createForm', {}, { idempotencyKey: 'k1' })],
    [
      'exportSubmissions',
      () =>
        request(
          'exportSubmissions',
          { form: 'form_1', format: 'json' },
          { idempotencyKey: 'k1' },
        ),
    ],
  ])('%s sends its idempotency key as a header', (_, send) => {
    expect(send().headers).toEqual({ 'Idempotency-Key': 'k1' });
  });

  it('sends no header without a key', () => {
    expect(request('createForm', {})).not.toHaveProperty('headers');
    expect(request('createForm', {}, {})).not.toHaveProperty('headers');
  });
});
