import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { Schema } from 'effect';
import type { CommandDefinition, CommandInvocation } from '@opencode/plugin/promise/command';
import plugin, { createEditTool, createTool } from '../src/index.ts';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZQmcAAAAASUVORK5CYII=',
  'base64',
);
const webp = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0, 0, 0, 0]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from([1, 2, 3]),
]);
const jpeg = Buffer.from([255, 216, 255, 224, 0, 0, 255, 217]);
const envKeys = [
  'AZURE_OPENAI_ENDPOINT',
  'AZURE_OPENAI_BASE_URL',
  'AZURE_OPENAI_API_KEY',
  'AZURE_IMAGE_API_KEY',
  'AZURE_IMAGE_DEPLOYMENT',
  'AZURE_OPENAI_IMAGE_DEPLOYMENT',
  'AZURE_OPENAI_IMAGE_API_VERSION',
] as const;

type Handler = (request: Request) => Response | Promise<Response>;
type Tool = NonNullable<ReturnType<typeof createTool>>;
type EditTool = NonNullable<ReturnType<typeof createEditTool>>;

function jsonResponse(body: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(body), {
    status: init.status,
    headers: { 'content-type': 'application/json', ...init.headers },
  });
}

async function handleRequest(request: IncomingMessage, response: ServerResponse, handler: Handler): Promise<void> {
  response.on('error', () => {});
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk as Buffer));
    const body = Buffer.concat(chunks);
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      if (value === undefined) continue;
      if (Array.isArray(value)) value.forEach((entry) => headers.append(name, entry));
      else headers.set(name, value);
    }
    const webRequest = new Request(new URL(request.url ?? '/', `http://${request.headers.host ?? '127.0.0.1'}`), {
      method: request.method,
      headers,
      body: body.length > 0 ? new Uint8Array(body) : undefined,
    });
    const webResponse = await handler(webRequest);
    if (response.destroyed || response.writableEnded) return;
    webResponse.headers.forEach((value, name) => response.setHeader(name, value));
    response.statusCode = webResponse.status;
    response.end(Buffer.from(await webResponse.arrayBuffer()));
  } catch (error) {
    if (!response.headersSent && !response.destroyed) response.writeHead(500, { 'content-type': 'text/plain' });
    if (!response.writableEnded && !response.destroyed) {
      response.end(error instanceof Error ? error.message : String(error));
    }
  }
}

async function runTool(tool: Tool, input: unknown, signal: AbortSignal = new AbortController().signal) {
  return tool.execute(Schema.decodeUnknownSync(tool.input)(input), { signal, progress: async () => {} });
}

async function runEditTool(tool: EditTool, input: unknown, signal: AbortSignal = new AbortController().signal) {
  return tool.execute(Schema.decodeUnknownSync(tool.input)(input), { signal, progress: async () => {} });
}

async function fixture(t: TestContext, handler: Handler, options: Record<string, unknown> = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'opencode-azure-image-'));
  const savedEnv = new Map<string, string | undefined>(envKeys.map((key) => [key, process.env[key]]));
  for (const key of envKeys) delete process.env[key];
  const server = createServer((request, response) => {
    void handleRequest(request, response, handler);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('test server did not bind to a TCP port');
  const baseUrl = `http://127.0.0.1:${(address as AddressInfo).port}`;
  t.after(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(directory, { recursive: true, force: true });
    for (const [key, value] of savedEnv) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const toolOptions = {
    endpoint: baseUrl,
    apiKey: 'test-key',
    deployment: 'test deployment',
    logPath: false,
    ...options,
  };
  const tool = createTool(toolOptions, directory)!;
  const editTool = createEditTool(toolOptions, directory)!;
  return {
    directory,
    baseUrl,
    tool,
    editTool,
    run: (input: unknown, signal?: AbortSignal) => runTool(tool, input, signal),
    runEdit: (input: unknown, signal?: AbortSignal) => runEditTool(editTool, input, signal),
  };
}

test('generation sends Azure parameters and saves unique PNG files with attachments', async (t) => {
  const f = await fixture(t, async (request) => {
    assert.equal(new URL(request.url).pathname, '/openai/deployments/test%20deployment/images/generations');
    assert.equal(new URL(request.url).searchParams.get('api-version'), '2025-04-01-preview');
    assert.equal(request.headers.get('api-key'), 'test-key');
    assert.deepEqual(await request.json(), { prompt: 'test', n: 1, size: '1024x1024', quality: 'medium' });
    return jsonResponse({ data: [{ b64_json: png.toString('base64'), revised_prompt: 'revised' }] });
  });
  const first = await f.run({ prompt: 'test', quality: 'medium', filename: 'sample' });
  const second = await f.run({ prompt: 'test', quality: 'medium', filename: 'sample' });
  assert.notEqual(first.output.files[0], second.output.files[0]);
  assert.ok(first.output.files[0].startsWith(`${f.directory}/generated-images/sample-`));
  assert.deepEqual(await readFile(first.output.files[0]), png);
  assert.equal(first.output.revised_prompt, 'revised');
  const attachment = first.content[1];
  assert.equal(attachment.type, 'file');
  if (attachment.type === 'file') {
    assert.equal(attachment.mime, 'image/png');
    assert.equal(attachment.uri, `data:image/png;base64,${png.toString('base64')}`);
  }
});

test('v1 endpoint uses deployment in model and detects JPEG bytes', async (t) => {
  const f = await fixture(t, async (request) => {
    assert.equal(new URL(request.url).pathname, '/openai/v1/images/generations');
    assert.equal(new URL(request.url).searchParams.get('api-version'), 'preview');
    const body = (await request.json()) as Record<string, unknown>;
    assert.equal(body.model, 'custom');
    assert.equal(body.output_format, 'jpeg');
    assert.equal(body.output_compression, 80);
    return jsonResponse({ data: [{ b64_json: Buffer.from([255, 216, 255, 224]).toString('base64') }] });
  });
  const tool = createTool(
    { endpoint: `${f.baseUrl}/openai/v1/`, apiKey: 'test-key', deployment: 'custom', logPath: false },
    f.directory,
  )!;
  const result = await runTool(tool, { prompt: 'test', output_format: 'jpeg', output_compression: 80 });
  assert.ok(result.output.files[0].endsWith('.jpg'));
  const attachment = result.content[1];
  assert.equal(attachment.type, 'file');
  if (attachment.type === 'file') assert.equal(attachment.mime, 'image/jpeg');
});

test('URL downloads use image bytes rather than content-type and receive no API key', async (t) => {
  const f = await fixture(t, (request) => {
    if (new URL(request.url).pathname === '/image') {
      assert.equal(request.headers.has('api-key'), false);
      return new Response(png, { headers: { 'content-type': 'application/octet-stream' } });
    }
    return jsonResponse({ data: [{ url: new URL('/image', request.url).href }] });
  });
  const result = await f.run({ prompt: 'test' });
  assert.ok(result.output.files[0].endsWith('.png'));
});

test('batch generation saves uniquely suffixed files for each image format', async (t) => {
  const f = await fixture(t, async (request) => {
    assert.deepEqual(await request.json(), { prompt: 'two', n: 2, size: '1024x1024' });
    return jsonResponse({
      data: [
        { b64_json: png.toString('base64'), revised_prompt: 'first revised' },
        { b64_json: webp.toString('base64'), revised_prompt: 'second revised' },
      ],
    });
  });
  const result = await f.run({ prompt: 'two', n: 2, filename: 'pair' });
  assert.equal(result.output.files.length, 2);
  assert.ok(result.output.files[0].endsWith('-1.png'));
  assert.ok(result.output.files[1].endsWith('-2.webp'));
  assert.deepEqual(await readFile(result.output.files[0]), png);
  assert.deepEqual(await readFile(result.output.files[1]), webp);
  assert.equal(result.output.revised_prompt, 'second revised');
  assert.equal(result.content.length, 3);
  const attachment = result.content[2];
  assert.equal(attachment.type, 'file');
  if (attachment.type === 'file') assert.equal(attachment.mime, 'image/webp');
});

test('invalid inputs and incompatible options fail before an HTTP request', async (t) => {
  let requests = 0;
  const f = await fixture(t, () => {
    requests++;
    return jsonResponse({});
  });
  for (const input of [
    { prompt: ' ' },
    { prompt: 'test', n: 1.5 },
    { prompt: 'test', n: 0 },
    { prompt: 'test', n: 11 },
    { prompt: 'test', filename: '../escape' },
    { prompt: 'test', background: 'transparent', output_format: 'jpeg' },
    { prompt: 'test', output_compression: 50 },
  ]) {
    await assert.rejects(f.run(input));
  }
  assert.equal(requests, 0);
  assert.throws(() => createTool({ timeoutMs: -1 }, f.directory));
  assert.throws(() => createTool({ endpoint: 123 }, f.directory));
});

test('Azure errors retain code, request ID, and retry guidance', async (t) => {
  const f = await fixture(t, () =>
    jsonResponse(
      { error: { code: 'RateLimit', message: 'Slow down' } },
      { status: 429, headers: { 'apim-request-id': 'request-123', 'retry-after': '30' } },
    ),
  );
  await assert.rejects(f.run({ prompt: 'test' }), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(
      error.message,
      'Azure image request failed (429, RateLimit): Slow down [request ID: request-123] [Retry-After: 30]',
    );
    return true;
  });
});

test('malformed responses and non-image data are rejected', async (t) => {
  for (const payload of [
    'not json',
    JSON.stringify({ data: [] }),
    JSON.stringify({ data: [{ b64_json: '%%%' }] }),
    JSON.stringify({ data: [{ b64_json: Buffer.from('html').toString('base64') }] }),
  ]) {
    const f = await fixture(t, () => new Response(payload));
    await assert.rejects(f.run({ prompt: 'test' }));
  }
});

test('cancellation stops before HTTP and timeout interrupts a pending request', async (t) => {
  let requests = 0;
  const f = await fixture(
    t,
    async () => {
      requests++;
      await new Promise((resolve) => setTimeout(resolve, 100));
      return jsonResponse({});
    },
    { timeoutMs: 20 },
  );
  await assert.rejects(f.run({ prompt: 'test' }, AbortSignal.abort()));
  assert.equal(requests, 0);
  await assert.rejects(f.run({ prompt: 'test' }));
  assert.equal(requests, 1);
});

test('setup registers azure_imagegen and azure_imageedit from ctx.options and ctx.location.directory', async (t) => {
  let seenPath = '';
  let seenApiKey: string | null = null;
  const f = await fixture(t, (request) => {
    seenPath = new URL(request.url).pathname;
    seenApiKey = request.headers.get('api-key');
    return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
  });
  const tools: Tool[] = [];
  const commands: CommandDefinition[] = [];
  const context = {
    options: { endpoint: f.baseUrl, apiKey: 'setup-key', deployment: 'setup deployment', logPath: false },
    location: { directory: f.directory },
    tool: {
      async transform(callback: (editor: { add(tool: Tool): void }) => void) {
        callback({ add: (tool) => tools.push(tool) });
        return { dispose: async () => {} };
      },
    },
    command: {
      async transform(callback: (editor: { add(command: CommandDefinition): void }) => void) {
        callback({ add: (command) => commands.push(command) });
        return { dispose: async () => {} };
      },
    },
    session: {
      async synthetic() {},
    },
  };
  await plugin.setup(context as unknown as Parameters<typeof plugin.setup>[0]);
  assert.equal(plugin.id, 'azure-image');
  assert.equal(tools.length, 2);
  assert.equal(tools[0].name, 'azure_imagegen');
  assert.equal(tools[1].name, 'azure_imageedit');
  assert.equal(commands.length, 1);
  assert.equal(commands[0].name, 'azure-image-stats');
  const result = await runTool(tools[0], { prompt: 'from setup' });
  assert.equal(seenPath, '/openai/deployments/setup%20deployment/images/generations');
  assert.equal(seenApiKey, 'setup-key');
  assert.ok(result.output.files[0].startsWith(`${f.directory}/generated-images/`));
});

test('environment variables supply configuration and plugin options override them', async (t) => {
  const seen: string[] = [];
  const f = await fixture(t, (request) => {
    seen.push(`${new URL(request.url).pathname} ${request.headers.get('api-key')}`);
    return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
  });
  process.env.AZURE_OPENAI_ENDPOINT = f.baseUrl;
  process.env.AZURE_OPENAI_API_KEY = 'env-key';
  process.env.AZURE_IMAGE_DEPLOYMENT = 'env deployment';
  await runTool(createTool({ logPath: false }, f.directory)!, { prompt: 'env only' });
  assert.deepEqual(seen, ['/openai/deployments/env%20deployment/images/generations env-key']);

  await runTool(
    createTool(
      { endpoint: f.baseUrl, apiKey: 'option-key', deployment: 'option deployment', logPath: false },
      f.directory,
    )!,
    { prompt: 'options win' },
  );
  assert.deepEqual(seen, [
    '/openai/deployments/env%20deployment/images/generations env-key',
    '/openai/deployments/option%20deployment/images/generations option-key',
  ]);
});

test('per-tool azure_imagegen/azure_imageedit options override top-level options with fallback', async (t) => {
  const seen: string[] = [];
  const handler: Handler = async (request) => {
    const url = new URL(request.url);
    seen.push(`${url.pathname}?api-version=${url.searchParams.get('api-version')} ${request.headers.get('api-key')}`);
    if (url.pathname.endsWith('/images/edits')) await new Promise((resolve) => setTimeout(resolve, 100));
    return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
  };
  const genFixture = await fixture(t, handler);
  const editFixture = await fixture(t, handler);
  process.env.AZURE_OPENAI_ENDPOINT = editFixture.baseUrl;
  process.env.AZURE_OPENAI_API_KEY = 'env-key';
  process.env.AZURE_IMAGE_DEPLOYMENT = 'env deployment';
  process.env.AZURE_OPENAI_IMAGE_API_VERSION = 'env-version';
  const options = {
    endpoint: genFixture.baseUrl,
    apiKey: 'top-key',
    deployment: 'top deployment',
    apiVersion: 'top-version',
    logPath: false,
    azure_imagegen: { apiKey: 'gen-key', deployment: 'gen deployment', apiVersion: 'gen-version' },
    azure_imageedit: { endpoint: editFixture.baseUrl, deployment: 'edit deployment', timeoutMs: 20 },
  };
  await runTool(createTool(options, genFixture.directory)!, { prompt: 'per-tool generation' });
  await writeFile(join(editFixture.directory, 'input.png'), png);
  // The edit override's 20ms timeout interrupts the handler's 100ms delay,
  // while its apiKey/apiVersion fall back to the top-level options.
  await assert.rejects(
    runEditTool(createEditTool(options, editFixture.directory)!, { prompt: 'per-tool edit', images: ['input.png'] }),
  );
  assert.deepEqual(seen, [
    '/openai/deployments/gen%20deployment/images/generations?api-version=gen-version gen-key',
    '/openai/deployments/edit%20deployment/images/edits?api-version=top-version top-key',
  ]);
});

test('MAI uses its own routes, numeric generation dimensions, and repeated edit image parts', async (t) => {
  const f = await fixture(
    t,
    async (request) => {
      const url = new URL(request.url);
      assert.equal(url.searchParams.has('api-version'), false);
      assert.equal(request.headers.get('api-key'), 'test-key');
      assert.equal(request.headers.has('authorization'), false);
      if (url.pathname === '/mai/v1/images/generations') {
        assert.equal(request.headers.get('content-type'), 'application/json');
        assert.deepEqual(await request.json(), {
          model: 'my-mai-deployment',
          prompt: 'generate',
          width: 1536,
          height: 1024,
          background: 'transparent',
        });
      } else {
        assert.equal(url.pathname, '/mai/v1/images/edits');
        const form = await request.formData();
        assert.equal(form.get('model'), 'my-mai-deployment');
        assert.equal(form.get('prompt'), 'edit');
        assert.deepEqual([...form.keys()].sort(), ['image', 'image', 'model', 'prompt']);
        const images = form.getAll('image');
        assert.ok(images[0] instanceof File);
        assert.ok(images[1] instanceof File);
        assert.deepEqual(Buffer.from(await images[0].arrayBuffer()), png);
        assert.deepEqual(Buffer.from(await images[1].arrayBuffer()), jpeg);
      }
      return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
    },
    { apiFamily: 'mai', deployment: 'my-mai-deployment', apiVersion: 'openai-fallback-version' },
  );
  const generated = await f.run({ prompt: 'generate', size: '1536x1024', background: 'transparent', n: 1 });
  await writeFile(join(f.directory, 'second.jpg'), jpeg);

  const editTool = createEditTool(
    {
      apiFamily: 'openai',
      endpoint: f.baseUrl,
      apiKey: 'test-key',
      deployment: 'my-mai-deployment',
      azure_imageedit: { apiFamily: 'mai', endpoint: `${f.baseUrl}/mai/v1/?api-version=preview` },
      logPath: false,
    },
    f.directory,
  )!;
  const edited = await runEditTool(editTool, {
    prompt: 'edit',
    images: [generated.output.files[0], 'second.jpg'],
    size: 'auto',
    output_format: 'png',
  });
  assert.deepEqual(await readFile(edited.output.files[0]), png);
});

test('BFL uses Bearer auth and JSON for FLUX.2 generation and multi-image edits', async (t) => {
  const f = await fixture(
    t,
    async (request) => {
      const url = new URL(request.url);
      assert.equal(request.headers.has('api-key'), false);
      if (url.pathname === '/result') {
        assert.equal(request.headers.has('authorization'), false);
        return new Response(png);
      }
      assert.equal(url.pathname, '/providers/blackforestlabs/v1/flux-2-pro');
      assert.equal(url.searchParams.get('api-version'), 'preview');
      assert.equal(request.headers.get('authorization'), 'Bearer test-key');
      assert.equal(request.headers.get('content-type'), 'application/json');
      const body = (await request.json()) as Record<string, unknown>;
      if (body.prompt === 'generate') {
        assert.deepEqual(body, {
          model: 'FLUX.2-pro',
          prompt: 'generate',
          width: 1536,
          height: 1024,
          num_images: 1,
          output_format: 'jpeg',
        });
        return jsonResponse({ data: [{ b64_json: jpeg.toString('base64') }] });
      }
      assert.deepEqual(body, {
        model: 'FLUX.2-pro',
        prompt: 'edit',
        num_images: 1,
        input_image: jpeg.toString('base64'),
        input_image_2: png.toString('base64'),
      });
      return jsonResponse({ data: [{ url: new URL('/result', request.url).href }] });
    },
    { apiFamily: 'bfl', deployment: 'FLUX.2-pro' },
  );
  const generated = await f.run({ prompt: 'generate', size: '1536x1024', output_format: 'jpeg' });
  assert.ok(generated.output.files[0].endsWith('.jpg'));
  await writeFile(join(f.directory, 'reference.png'), png);
  const edited = await f.runEdit({
    prompt: 'edit',
    images: [generated.output.files[0], 'reference.png'],
    size: 'auto',
  });
  assert.deepEqual(await readFile(edited.output.files[0]), png);
});

test('BFL resolves FLUX model routes separately from deployment names', async (t) => {
  const seen: Array<{ route: string; body: unknown }> = [];
  const f = await fixture(t, async (request) => {
    const url = new URL(request.url);
    seen.push({ route: url.pathname + url.search, body: await request.json() });
    return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
  });
  const options = { apiFamily: 'bfl', endpoint: f.baseUrl, apiKey: 'test-key', logPath: false };
  await runTool(
    createTool(
      { ...options, endpoint: `${f.baseUrl}/providers/blackforestlabs/v1/flux-2-flex`, deployment: 'custom-flex' },
      f.directory,
    )!,
    { prompt: 'flex' },
  );
  await writeFile(join(f.directory, 'reference.png'), png);
  await runEditTool(createEditTool({ ...options, deployment: 'FLUX.1-Kontext-pro' }, f.directory)!, {
    prompt: 'kontext',
    images: ['reference.png'],
    size: '1536x1024',
  });
  const flux11 = { ...options, deployment: 'FLUX-1.1-pro' };
  await runTool(createTool(flux11, f.directory)!, { prompt: 'flux 1.1', size: '1024x1024' });
  await assert.rejects(
    runEditTool(createEditTool(flux11, f.directory)!, { prompt: 'edit', images: ['reference.png'] }),
    /FLUX-1\.1-pro supports generation only/u,
  );
  assert.deepEqual(seen, [
    {
      route: '/providers/blackforestlabs/v1/flux-2-flex?api-version=preview',
      body: { model: 'custom-flex', prompt: 'flex', num_images: 1 },
    },
    {
      route: '/providers/blackforestlabs/v1/flux-kontext-pro?api-version=preview',
      body: {
        model: 'FLUX.1-Kontext-pro',
        prompt: 'kontext',
        aspect_ratio: '3:2',
        input_image: png.toString('base64'),
      },
    },
    {
      route: '/providers/blackforestlabs/v1/flux-pro-1.1?api-version=preview',
      body: { model: 'FLUX-1.1-pro', prompt: 'flux 1.1', width: 1024, height: 1024 },
    },
  ]);
});

test('MAI and BFL reject unsupported options and excess reference images before HTTP', async (t) => {
  let requests = 0;
  const f = await fixture(
    t,
    () => {
      requests++;
      return jsonResponse({});
    },
    { apiFamily: 'mai' },
  );
  await assert.rejects(f.run({ prompt: 'generate', n: 2, quality: 'high' }), /MAI does not support n > 1, quality/u);
  await assert.rejects(f.run({ prompt: 'generate', size: '512x1024' }), /at least 768 pixels/u);
  await assert.rejects(f.runEdit({ prompt: 'edit', images: Array(6).fill('reference.png') }), /at most 5/u);
  await assert.rejects(
    f.runEdit({ prompt: 'edit', images: ['reference.png'], size: '1024x1024', mask: 'mask.png' }),
    /MAI does not support mask, explicit size for edits/u,
  );

  const editTool = createEditTool(
    {
      endpoint: f.baseUrl,
      apiKey: 'test-key',
      deployment: 'unused-for-edit',
      azure_imageedit: { apiFamily: 'bfl', deployment: 'FLUX.2-flex' },
      logPath: false,
    },
    f.directory,
  )!;
  await assert.rejects(
    runEditTool(editTool, { prompt: 'edit', images: Array(11).fill('reference.png') }),
    /at most 10/u,
  );
  await assert.rejects(
    runEditTool(editTool, { prompt: 'edit', images: ['reference.png'], mask: 'mask.png' }),
    /BFL does not support mask/u,
  );
  assert.equal(requests, 0);
});

test('missing or invalid configuration fails at creation time, before registration or HTTP', async (t) => {
  let requests = 0;
  const f = await fixture(t, () => {
    requests++;
    return jsonResponse({});
  });
  assert.throws(() => createTool({}, f.directory), /Missing Azure endpoint/);
  assert.throws(
    () => createTool({ endpoint: 'not a url', apiKey: 'test-key', deployment: 'test' }, f.directory),
    /Invalid Azure endpoint/,
  );
  assert.throws(
    () => createTool({ endpoint: 'ftp://example.invalid', apiKey: 'test-key', deployment: 'test' }, f.directory),
    /must use HTTP or HTTPS/,
  );
  // A complete generation override does not rescue an unresolved edit config:
  // both tools are validated before either is registered.
  assert.throws(
    () => createTool({ azure_imagegen: { endpoint: f.baseUrl, apiKey: 'test-key', deployment: 'gen' } }, f.directory),
    /Missing Azure endpoint/,
  );
  assert.throws(
    () =>
      createEditTool(
        { endpoint: f.baseUrl, apiKey: 'test-key', deployment: 'top', azure_imageedit: { endpoint: 'not a url' } },
        f.directory,
      ),
    /Invalid Azure endpoint/,
  );
  assert.throws(() =>
    createTool(
      { endpoint: f.baseUrl, apiKey: 'test-key', deployment: 'top', azure_imagegen: { timeoutMs: -1 } },
      f.directory,
    ),
  );
  assert.throws(() =>
    createTool(
      { endpoint: f.baseUrl, apiKey: 'test-key', deployment: 'top', azure_imageedit: { deployment: ' ' } },
      f.directory,
    ),
  );
  const options = { endpoint: f.baseUrl, apiKey: 'test-key', deployment: 'top' };
  assert.throws(() => createTool({ ...options, apiFamily: 'unsupported' }, f.directory), /apiFamily/u);
  assert.throws(
    () => createTool({ ...options, azure_imageedit: { apiFamily: 'unsupported' } }, f.directory),
    /apiFamily/u,
  );
  assert.throws(
    () => createTool({ ...options, azure_imageedit: { apiFamily: 'bfl' } }, f.directory),
    /Invalid Azure BFL endpoint or deployment/u,
  );
  const tools: Tool[] = [];
  const commands: CommandDefinition[] = [];
  const context = {
    options: {},
    location: { directory: f.directory },
    tool: {
      async transform(callback: (editor: { add(tool: Tool): void }) => void) {
        callback({ add: (tool) => tools.push(tool) });
        return { dispose: async () => {} };
      },
    },
    command: {
      async transform(callback: (editor: { add(command: CommandDefinition): void }) => void) {
        callback({ add: (command) => commands.push(command) });
        return { dispose: async () => {} };
      },
    },
    session: {
      async synthetic() {},
    },
  };
  await assert.rejects(async () => {
    await plugin.setup(context as unknown as Parameters<typeof plugin.setup>[0]);
  }, /Missing Azure endpoint/);
  assert.equal(tools.length, 0);
  assert.equal(commands.length, 0);
  assert.equal(requests, 0);
});

test('enabled: false loads as a no-op without configuration validation or registration', async (t) => {
  const f = await fixture(t, () => jsonResponse({}));
  // No credentials are resolved from the cleared environment, and even
  // otherwise-invalid options are ignored while disabled.
  assert.equal(createTool({ enabled: false }, f.directory), undefined);
  assert.equal(createEditTool({ enabled: false }, f.directory), undefined);
  assert.equal(createTool({ enabled: false, endpoint: 123, timeoutMs: -1 }, f.directory), undefined);
  assert.equal(createEditTool({ enabled: false, endpoint: 123, timeoutMs: -1 }, f.directory), undefined);
  assert.equal(
    createTool(
      { enabled: false, azure_imagegen: { endpoint: 123 }, azure_imageedit: { apiFamily: 'unsupported' } },
      f.directory,
    ),
    undefined,
  );
  assert.throws(() => createTool({ enabled: 'false' }, f.directory), /enabled must be a boolean/);
  assert.throws(() => createEditTool({ enabled: 'false' }, f.directory), /enabled must be a boolean/);

  const tools: Tool[] = [];
  const commands: CommandDefinition[] = [];
  const context = {
    options: { enabled: false },
    location: { directory: f.directory },
    tool: {
      async transform(callback: (editor: { add(tool: Tool): void }) => void) {
        callback({ add: (tool) => tools.push(tool) });
        return { dispose: async () => {} };
      },
    },
    command: {
      async transform(callback: (editor: { add(command: CommandDefinition): void }) => void) {
        callback({ add: (command) => commands.push(command) });
        return { dispose: async () => {} };
      },
    },
    session: {
      async synthetic() {},
    },
  };
  await plugin.setup(context as unknown as Parameters<typeof plugin.setup>[0]);
  assert.equal(tools.length, 0);
  assert.equal(commands.length, 0);

  const enabledContext = { ...context, options: { enabled: true, endpoint: f.baseUrl, apiKey: 'k', deployment: 'd' } };
  await plugin.setup(enabledContext as unknown as Parameters<typeof plugin.setup>[0]);
  assert.equal(tools.length, 2);
  assert.equal(tools[0].name, 'azure_imagegen');
  assert.equal(tools[1].name, 'azure_imageedit');
  assert.equal(commands.length, 1);
  assert.equal(commands[0].name, 'azure-image-stats');
});

test('generation logs metadata-only results and logPath options control the destination', async (t) => {
  const logDirectory = await mkdtemp(join(tmpdir(), 'opencode-azure-image-log-'));
  const xdgDirectory = await mkdtemp(join(tmpdir(), 'opencode-azure-image-xdg-'));
  t.after(async () => {
    await rm(logDirectory, { recursive: true, force: true });
    await rm(xdgDirectory, { recursive: true, force: true });
  });
  const logPath = join(logDirectory, 'logs', 'azure-image.jsonl');
  const ok = await fixture(t, () => jsonResponse({ data: [{ b64_json: png.toString('base64') }] }), { logPath });
  await ok.run({ prompt: 'log probe prompt', quality: 'low' });
  const failing = await fixture(
    t,
    () => jsonResponse({ error: { code: 'RateLimit', message: 'Slow down' } }, { status: 429 }),
    { logPath },
  );
  await assert.rejects(failing.run({ prompt: 'log probe prompt' }));

  const text = await readFile(logPath, 'utf8');
  const entries = text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.equal(entries.length, 2);
  const [generated, failed] = entries;
  assert.equal(typeof generated.time, 'string');
  assert.equal(generated.event, 'generated');
  assert.equal(generated.apiFamily, 'openai');
  assert.equal(generated.deployment, 'test deployment');
  assert.equal(generated.endpoint, ok.baseUrl);
  assert.equal(generated.apiVersion, '2025-04-01-preview');
  assert.equal(generated.size, '1024x1024');
  assert.equal(generated.quality, 'low');
  assert.equal(generated.n, 1);
  assert.deepEqual(generated.formats, ['png']);
  assert.equal((generated.files as string[]).length, 1);
  assert.ok((generated.files as string[])[0].endsWith('.png'));
  assert.ok(!(generated.files as string[])[0].includes('/'));
  assert.equal(generated.totalBytes, png.length);
  assert.equal(typeof generated.durationMs, 'number');
  assert.deepEqual(Object.keys(failed).sort(), [
    'apiFamily',
    'azureCode',
    'azureStatus',
    'deployment',
    'durationMs',
    'event',
    'reason',
    'time',
  ]);
  assert.equal(failed.event, 'failed');
  assert.equal(failed.apiFamily, 'openai');
  assert.equal(failed.reason, 'azure-error');
  assert.equal(failed.azureStatus, 429);
  assert.equal(failed.azureCode, 'RateLimit');
  assert.equal(failed.deployment, 'test deployment');
  for (const sensitive of ['test-key', 'log probe prompt', 'Slow down', png.toString('base64')]) {
    assert.ok(!text.includes(sensitive));
  }

  assert.throws(() => createTool({ logPath: true }, ok.directory));
  assert.throws(() => createTool({ logPath: ' ' }, ok.directory));
  assert.throws(() => createTool({ logPath: 123 }, ok.directory));

  // logPath: false (the fixture default) writes nothing to the default location.
  const savedXdg = process.env.XDG_CONFIG_HOME;
  process.env.XDG_CONFIG_HOME = xdgDirectory;
  t.after(() => {
    if (savedXdg === undefined) delete process.env.XDG_CONFIG_HOME;
    else process.env.XDG_CONFIG_HOME = savedXdg;
  });
  const silent = await fixture(t, () => jsonResponse({ data: [{ b64_json: png.toString('base64') }] }));
  await silent.run({ prompt: 'quiet' });
  await assert.rejects(readFile(join(xdgDirectory, 'opencode', 'azure-image.jsonl'), 'utf8'));
});

test('setup registers azure-image-stats reporting in-memory counters without sensitive data', async (t) => {
  const f = await fixture(t, async (request) => {
    const raw = await request.text();
    if (raw.includes('stats fail probe')) {
      return jsonResponse({ error: { code: 'RateLimit', message: 'Slow down' } }, { status: 429 });
    }
    return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
  });
  const tools: Tool[] = [];
  const commands: CommandDefinition[] = [];
  const synthetic: Array<{ sessionID: string; text: string }> = [];
  const context = {
    options: {
      apiFamily: 'mai',
      endpoint: f.baseUrl,
      apiKey: 'stats-key',
      deployment: 'stats deployment',
      azure_imagegen: { apiFamily: 'openai', deployment: 'stats gen deployment' },
      azure_imageedit: { deployment: 'stats edit deployment' },
      logPath: false,
    },
    location: { directory: f.directory },
    tool: {
      async transform(callback: (editor: { add(tool: Tool): void }) => void) {
        callback({ add: (tool) => tools.push(tool) });
        return { dispose: async () => {} };
      },
    },
    command: {
      async transform(callback: (editor: { add(command: CommandDefinition): void }) => void) {
        callback({ add: (command) => commands.push(command) });
        return { dispose: async () => {} };
      },
    },
    session: {
      async synthetic(input: { sessionID: string; text: string }) {
        synthetic.push(input);
      },
    },
  };
  await plugin.setup(context as unknown as Parameters<typeof plugin.setup>[0]);
  assert.equal(commands.length, 1);
  assert.equal(commands[0].name, 'azure-image-stats');
  assert.equal(commands[0].description, 'Show azure-image statistics');
  const runStats = () =>
    commands[0].execute({
      sessionID: 'test-session',
      prompt: { text: '' },
      delivery: 'queue',
    } as CommandInvocation);

  // Zero state before any generation.
  await runStats();
  assert.equal(synthetic.length, 1);
  assert.equal(synthetic[0].sessionID, 'test-session');
  assert.match(synthetic[0].text, /\*\*azure-image stats\*\* \(since last plugin reload\)/u);
  assert.match(
    synthetic[0].text,
    /generate: stats gen deployment · endpoint: http:\/\/127\.0\.0\.1:\d+ · API: openai/u,
  );
  assert.match(synthetic[0].text, /edit: stats edit deployment · endpoint: http:\/\/127\.0\.0\.1:\d+ · API: mai/u);
  assert.match(synthetic[0].text, /calls: 0 \(generate 0, edit 0\) — generated 0 \(avg 0ms\) · failed 0/u);
  assert.match(synthetic[0].text, /failures by reason: none/u);
  assert.match(synthetic[0].text, /last generated: none/u);

  await runTool(tools[0], { prompt: 'stats probe prompt', filename: 'stats-probe' });
  await assert.rejects(runTool(tools[0], { prompt: 'stats fail probe' }));
  await writeFile(join(f.directory, 'stats-input.png'), png);
  await runTool(tools[1], { prompt: 'edit stats probe', images: ['stats-input.png'], filename: 'stats-edit' });

  await runStats();
  assert.equal(synthetic.length, 2);
  const text = synthetic[1].text;
  assert.match(text, /calls: 3 \(generate 2, edit 1\) — generated 2 \(avg \d+ms\) · failed 1/u);
  assert.match(text, new RegExp(`images: 2 · ${png.length * 2} bytes · formats: png ×2`, 'u'));
  assert.match(text, /failures by reason: azure-error ×1/u);
  assert.match(text, /azure errors: 429 RateLimit ×1/u);
  assert.match(text, /last generated: \d{4}-\d{2}-\d{2}T[^\s]+ · stats-edit-[^\s]+\.png/u);
  for (const sensitive of [
    'stats-key',
    'stats probe prompt',
    'stats fail probe',
    'edit stats probe',
    'Slow down',
    png.toString('base64'),
  ]) {
    assert.ok(!text.includes(sensitive));
  }
  // Last-generated files are basenames only, never full paths.
  assert.ok(!text.includes(f.directory));
});

test('edit sends multipart image parts to the edits endpoint and saves results', async (t) => {
  const f = await fixture(t, async (request) => {
    assert.equal(new URL(request.url).pathname, '/openai/deployments/test%20deployment/images/edits');
    assert.equal(new URL(request.url).searchParams.get('api-version'), '2025-04-01-preview');
    assert.equal(request.headers.get('api-key'), 'test-key');
    assert.match(request.headers.get('content-type') ?? '', /^multipart\/form-data;/u);
    const form = await request.formData();
    assert.equal(form.get('model'), null);
    assert.equal(form.get('prompt'), 'edit probe');
    assert.equal(form.get('n'), '1');
    assert.equal(form.get('size'), '1024x1024');
    assert.equal(form.get('quality'), 'low');
    assert.equal(form.get('input_fidelity'), 'high');
    const images = form.getAll('image[]').filter((value): value is File => value instanceof File);
    assert.equal(images.length, 2);
    assert.deepEqual(
      images.map((image) => image.name),
      ['input.png', 'photo.jpg'],
    );
    assert.deepEqual(
      images.map((image) => image.type),
      ['image/png', 'image/jpeg'],
    );
    assert.deepEqual(Buffer.from(await images[0].arrayBuffer()), png);
    assert.deepEqual(Buffer.from(await images[1].arrayBuffer()), jpeg);
    const mask = form.get('mask');
    assert.ok(mask instanceof File);
    assert.equal(mask.name, 'mask.png');
    assert.deepEqual(Buffer.from(await mask.arrayBuffer()), png);
    return jsonResponse({ data: [{ b64_json: png.toString('base64'), revised_prompt: 'edited' }] });
  });
  await writeFile(join(f.directory, 'input.png'), png);
  await writeFile(join(f.directory, 'photo.jpg'), jpeg);
  await writeFile(join(f.directory, 'mask.png'), png);
  const result = await f.runEdit({
    prompt: 'edit probe',
    images: ['input.png', 'photo.jpg'],
    mask: 'mask.png',
    quality: 'low',
    input_fidelity: 'high',
    filename: 'edited',
  });
  assert.ok(result.output.files[0].startsWith(`${f.directory}/generated-images/edited-`));
  assert.ok(result.output.files[0].endsWith('.png'));
  assert.deepEqual(await readFile(result.output.files[0]), png);
  assert.equal(result.output.revised_prompt, 'edited');
  assert.match(result.content[0].type === 'text' ? result.content[0].text : '', /^Edited 1 image:/u);
});

test('v1 edit endpoint sends the deployment as the multipart model field', async (t) => {
  const f = await fixture(t, async (request) => {
    assert.equal(new URL(request.url).pathname, '/openai/v1/images/edits');
    assert.equal(new URL(request.url).searchParams.get('api-version'), 'preview');
    const form = await request.formData();
    assert.equal(form.get('model'), 'custom');
    assert.equal(form.getAll('image[]').length, 1);
    return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
  });
  await writeFile(join(f.directory, 'input.png'), png);
  const editTool = createEditTool(
    { endpoint: `${f.baseUrl}/openai/v1/`, apiKey: 'test-key', deployment: 'custom', logPath: false },
    f.directory,
  )!;
  const result = await runEditTool(editTool, { prompt: 'v1 edit', images: ['input.png'] });
  assert.ok(result.output.files[0].endsWith('.png'));
});

test('invalid edit inputs fail before an HTTP request', async (t) => {
  let requests = 0;
  const f = await fixture(t, () => {
    requests++;
    return jsonResponse({});
  });
  await writeFile(join(f.directory, 'input.png'), png);
  await writeFile(join(f.directory, 'input.webp'), webp);
  await writeFile(join(f.directory, 'photo.jpg'), jpeg);
  await writeFile(join(f.directory, 'notes.txt'), 'not an image');

  await assert.rejects(f.runEdit({ prompt: 'edit', images: [] }));
  await assert.rejects(f.runEdit({ prompt: 'edit', images: Array.from({ length: 17 }, () => 'input.png') }));
  await assert.rejects(
    f.runEdit({ prompt: 'edit', images: ['missing.png'] }),
    /Invalid image input: could not read images\[0\] \(missing\.png\)/u,
  );
  await assert.rejects(f.runEdit({ prompt: 'edit', images: ['input.webp'] }), /not a supported PNG or JPEG image/u);
  await assert.rejects(f.runEdit({ prompt: 'edit', images: ['notes.txt'] }), /not a supported PNG or JPEG image/u);
  await assert.rejects(
    f.runEdit({ prompt: 'edit', images: ['photo.jpg'], mask: 'photo.jpg' }),
    /Invalid image input: mask must be a PNG image/u,
  );
  await assert.rejects(
    f.runEdit({ prompt: 'edit', images: ['input.png'], background: 'transparent', output_format: 'jpeg' }),
    /Transparent backgrounds require output_format: "png"/u,
  );
  await assert.rejects(
    f.runEdit({ prompt: 'edit', images: ['input.png'], output_format: 'png', output_compression: 50 }),
    /output_compression requires output_format: "jpeg"/u,
  );
  assert.equal(requests, 0);
});

test('edit logs metadata-only results with operation and input basenames', async (t) => {
  const logDirectory = await mkdtemp(join(tmpdir(), 'opencode-azure-image-edit-log-'));
  t.after(async () => {
    await rm(logDirectory, { recursive: true, force: true });
  });
  const logPath = join(logDirectory, 'azure-image.jsonl');
  const f = await fixture(
    t,
    async (request) => {
      const raw = await request.text();
      if (raw.includes('edit fail probe')) {
        return jsonResponse({ error: { code: 'RateLimit', message: 'Slow down' } }, { status: 429 });
      }
      return jsonResponse({ data: [{ b64_json: png.toString('base64') }] });
    },
    { logPath },
  );
  await writeFile(join(f.directory, 'input.png'), png);
  await writeFile(join(f.directory, 'mask.png'), png);
  await f.runEdit({
    prompt: 'edit log probe',
    images: ['input.png'],
    mask: 'mask.png',
    input_fidelity: 'high',
    quality: 'low',
    filename: 'logged-edit',
  });
  await assert.rejects(f.runEdit({ prompt: 'edit fail probe', images: ['input.png'] }));

  const text = await readFile(logPath, 'utf8');
  const entries = text
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.equal(entries.length, 2);
  const [generated, failed] = entries;
  assert.equal(generated.event, 'generated');
  assert.equal(generated.operation, 'edit');
  assert.equal(generated.deployment, 'test deployment');
  assert.equal(generated.endpoint, f.baseUrl);
  assert.equal(generated.apiVersion, '2025-04-01-preview');
  assert.equal(generated.quality, 'low');
  assert.equal(generated.inputFidelity, 'high');
  assert.deepEqual(generated.inputImages, ['input.png']);
  assert.deepEqual(generated.inputFormats, ['png']);
  assert.equal(generated.mask, 'mask.png');
  assert.deepEqual(generated.formats, ['png']);
  assert.equal((generated.files as string[]).length, 1);
  assert.ok((generated.files as string[])[0].startsWith('logged-edit-'));
  assert.ok(!(generated.files as string[])[0].includes('/'));
  assert.equal(generated.totalBytes, png.length);
  assert.deepEqual(Object.keys(failed).sort(), [
    'apiFamily',
    'azureCode',
    'azureStatus',
    'deployment',
    'durationMs',
    'event',
    'inputFormats',
    'inputImages',
    'operation',
    'reason',
    'time',
  ]);
  assert.equal(failed.event, 'failed');
  assert.equal(failed.operation, 'edit');
  assert.equal(failed.reason, 'azure-error');
  assert.equal(failed.azureStatus, 429);
  assert.equal(failed.azureCode, 'RateLimit');
  for (const sensitive of ['test-key', 'edit log probe', 'edit fail probe', 'Slow down', png.toString('base64')]) {
    assert.ok(!text.includes(sensitive));
  }
  assert.ok(!text.includes(f.directory));
});
