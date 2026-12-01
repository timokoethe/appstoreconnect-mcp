import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import { StdioServerTransport } from '@modelcontextprotocol/server/stdio';
import { createServer } from '../build/server.js';
import {
  createListBetaAppLocalizations, createListBetaBuildLocalizations,
} from '../build/tools/list-beta-localizations.js';
import { rpc } from './helpers/rpc.js';

const cases = [
  {
    name: 'list_beta_app_localizations', idKey: 'appId', type: 'betaAppLocalizations',
    path: '/v1/apps/selected/betaAppLocalizations', field: 'description',
    create: createListBetaAppLocalizations,
  },
  {
    name: 'list_beta_build_localizations', idKey: 'buildId', type: 'betaBuildLocalizations',
    path: '/v1/builds/selected/betaBuildLocalizations', field: 'whatsNew',
    create: createListBetaBuildLocalizations,
  },
];

for (const { name, idKey, type, path, field, create } of cases) {
  const args = { [idKey]: 'selected', limit: 1 };
  const fields = { [`fields[${type}]`]: `locale,${field}`, limit: '1' };
  const first = { id: 'loc1', locale: 'de-DE', [field]: 'Grüße\nTesthinweis' };
  const second = { id: 'loc2', locale: 'en-US', [field]: null };
  const row = ({ id, ...attributes }) => ({
    type, id, attributes: { ...attributes, feedbackEmail: 'private@example.invalid' },
  });

  test(`${name} discovers and reads paginated text through MCP`, async (t) => {
    const server = createServer({ async get(requestPath, query) {
      assert.equal(requestPath, path);
      assert.deepEqual(query, query.cursor ? { ...fields, cursor: 'next' } : fields);
      return {
        data: [row(query.cursor ? second : first)],
        links: query.cursor ? {} : { next: `${path}?cursor=next` },
      };
    } });
    const input = new PassThrough();
    const output = new PassThrough();
    const client = rpc(input, output);
    await server.connect(new StdioServerTransport(input, output));
    t.after(async () => { client.close(); await server.close(); });
    await client.initialize();
    const { tools } = await client.request('tools/list');
    const tool = tools.find((entry) => entry.name === name);
    assert.equal(tool.annotations.readOnlyHint, true);
    assert.equal(tool.inputSchema.additionalProperties, false);

    const call = (arguments_) => client.request('tools/call', { name, arguments: arguments_ });
    const result = await call(args);
    const { nextCursor } = result.structuredContent;
    assert.equal(typeof nextCursor, 'string');
    assert.deepEqual(result.structuredContent.items, [first]);
    assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
    assert.equal((await call({ ...args, [idKey]: 'other', cursor: nextCursor })).isError, true);
    assert.deepEqual((await call({ ...args, cursor: nextCursor })).structuredContent,
      { items: [second], nextCursor: null });
  });

  test(`${name} validates arguments and upstream pages`, async () => {
    const invalid = create({ async get() { assert.fail('Unexpected request'); } });
    for (const input of [{}, { ...args, [idKey]: '../x' }, { ...args, include: 'app' }]) {
      await assert.rejects(invalid(input), { code: 'invalid_input' });
    }

    const list = (page) => create({ async get() { return page; } })(args);
    assert.deepEqual(await list({ data: [], links: {} }), { items: [], nextCursor: null });
    assert.deepEqual(await list({ data: [row({ id: second.id, locale: second.locale })], links: {} }),
      { items: [second], nextCursor: null });
    await assert.rejects(list({ data: [row({ ...first, [field]: 42 })], links: {} }),
      { code: 'upstream' });
    await assert.rejects(list({ data: [], links: { next: 'https://example.invalid/private' } }),
      { code: 'upstream' });
  });
}
