import { Plugin } from '@opencode/plugin';
import type { ToolContext } from '@opencode/plugin/promise/tool';
import { randomUUID } from 'node:crypto';
import { appendFileSync, mkdirSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { Option, Schema } from 'effect';

const NonBlankString = Schema.String.check(Schema.isPattern(/\S/u));

const DEFAULT_TIMEOUT_MS = 300_000;
const DEFAULT_SIZE = '1024x1024';
const DEPLOYMENT_API_VERSION = '2025-04-01-preview';
const V1_API_VERSION = 'preview';
const MAX_ERROR_DETAIL_LENGTH = 500;

const ToolOptions = Schema.Struct({
  endpoint: Schema.optional(NonBlankString),
  apiKey: Schema.optional(NonBlankString),
  deployment: Schema.optional(NonBlankString),
  apiVersion: Schema.optional(NonBlankString),
  timeoutMs: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 }))),
});

const Options = Schema.Struct({
  enabled: Schema.optional(Schema.Boolean),
  endpoint: Schema.optional(NonBlankString),
  apiKey: Schema.optional(NonBlankString),
  deployment: Schema.optional(NonBlankString),
  apiVersion: Schema.optional(NonBlankString),
  timeoutMs: Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 2_147_483_647 }))),
  azure_imagegen: Schema.optional(ToolOptions),
  azure_imageedit: Schema.optional(ToolOptions),
  logPath: Schema.optional(Schema.Union([NonBlankString, Schema.Literal(false)])),
});

const SizeOption = Schema.optional(Schema.String.check(Schema.isPattern(/^(?:auto|[1-9]\d*x[1-9]\d*)$/u))).annotate({
  description:
    'Image size, e.g. "1024x1024", "1536x1024", "1024x1536", or "auto". Supported dimensions depend on the deployment. Defaults to "1024x1024".',
});
const CountOption = Schema.optional(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 10 }))).annotate({
  description: 'Number of images to generate, from 1 to 10. Defaults to 1.',
});
const QualityOption = Schema.optional(Schema.Literals(['auto', 'low', 'medium', 'high', 'xhigh', 'max'])).annotate({
  description:
    'GPT-image quality. Most deployments support "low", "medium", and "high"; other values depend on the model. Omit to use the Azure default.',
});
const BackgroundOption = Schema.optional(Schema.Literals(['auto', 'transparent'])).annotate({
  description: 'Image background. Transparent backgrounds require PNG output and a supporting deployment.',
});
const OutputFormatOption = Schema.optional(Schema.Literals(['png', 'jpeg'])).annotate({
  description: 'Output image format for GPT-image deployments: "png" or "jpeg". Azure defaults to PNG.',
});
const OutputCompressionOption = Schema.optional(
  Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100 })),
).annotate({
  description: 'Compression setting from 0 to 100. Requires output_format: "jpeg".',
});
const OutputDirOption = Schema.optional(NonBlankString).annotate({
  description:
    'Directory to save images: an absolute path or a path relative to the current session location. Defaults to "generated-images".',
});
const FilenameOption = Schema.optional(
  NonBlankString.check(Schema.isPattern(/^[^/\\\u0000-\u001f]+$/u), Schema.isMaxLength(120)),
).annotate({
  description:
    'Filename prefix, without directory separators (at most 120 characters). A timestamp and unique suffix are added; existing files are never overwritten.',
});

const Input = Schema.Struct({
  prompt: NonBlankString.annotate({ description: 'Text description of the image to generate' }),
  size: SizeOption,
  n: CountOption,
  quality: QualityOption,
  background: BackgroundOption,
  output_format: OutputFormatOption,
  output_compression: OutputCompressionOption,
  outputDir: OutputDirOption,
  filename: FilenameOption,
});

const EditInput = Schema.Struct({
  prompt: NonBlankString.annotate({
    description: 'Text instruction describing how to edit the input image(s)',
  }),
  images: Schema.Array(NonBlankString).check(Schema.isMinLength(1), Schema.isMaxLength(16)).annotate({
    description:
      'Local PNG or JPEG image paths to edit (1 to 16 images, each under 50 MB): absolute paths, or paths relative to the current session location.',
  }),
  mask: Schema.optional(NonBlankString).annotate({
    description:
      'Optional local PNG mask path (under 4 MB, same dimensions as the first input image). Fully transparent pixels indicate the areas to edit.',
  }),
  size: SizeOption,
  n: CountOption,
  quality: QualityOption,
  input_fidelity: Schema.optional(Schema.Literals(['low', 'high'])).annotate({
    description:
      'How strongly the model preserves the input images\' style and features (especially faces): "low" (Azure default) or "high". Not supported by every deployment.',
  }),
  background: BackgroundOption,
  output_format: OutputFormatOption,
  output_compression: OutputCompressionOption,
  outputDir: OutputDirOption,
  filename: FilenameOption,
});

const Output = Schema.Struct({
  files: Schema.Array(Schema.String),
  revised_prompt: Schema.optional(Schema.String),
});

interface PreparedImageRequest {
  url: URL;
  body: string | FormData;
  headers: Record<string, string>;
  logFields: Record<string, unknown>;
}

const AzureError = Schema.Struct({
  code: Schema.optional(Schema.String),
  message: Schema.optional(Schema.String),
});

const AzureImage = Schema.Struct({
  url: Schema.optional(NonBlankString),
  b64_json: Schema.optional(Schema.Uint8ArrayFromBase64),
  revised_prompt: Schema.optional(Schema.String),
  error: Schema.optional(AzureError),
});

const decodeResponse = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      data: Schema.optional(Schema.Array(AzureImage)),
      error: Schema.optional(AzureError),
    }),
  ),
);

export default Plugin.define({
  id: 'azure-image',
  setup: async (ctx) => {
    const created = createToolsWithStats(ctx.options, ctx.location.directory);
    if (!created) return;
    const { generateTool, editTool, formatStats } = created;
    await ctx.tool.transform((editor) => {
      editor.add(generateTool);
      editor.add(editTool);
    });
    await ctx.command.transform((editor) => {
      editor.add({
        name: 'azure-image-stats',
        description: 'Show azure-image statistics',
        execute: async ({ sessionID }) => {
          await ctx.session.synthetic({ sessionID, text: formatStats() });
        },
      });
    });
  },
});

export function createTool(options: unknown, directory: string) {
  return createToolsWithStats(options, directory)?.generateTool;
}

export function createEditTool(options: unknown, directory: string) {
  return createToolsWithStats(options, directory)?.editTool;
}

// Both tools and their in-memory statistics share one closure so
// /azure-image-stats reports exactly the calls this instance has handled
// since it loaded.
function createToolsWithStats(options: unknown, directory: string) {
  // A disabled plugin loads as a no-op: no tool is created and no other
  // option or credential validation runs, so its config can stay in place.
  if (isDisabled(options)) return undefined;
  const configured = Schema.decodeUnknownSync(Options)(options ?? {});
  const generateOptions = resolveToolOptions(configured, 'generate');
  const editOptions = resolveToolOptions(configured, 'edit');
  // Fail plugin load before registration when either tool's resolved Azure
  // configuration is unresolved or invalid.
  const generateConfig = requireConfig(generateOptions);
  const editConfig = requireConfig(editOptions);
  const log = createMetadataLogger(configured.logPath ?? defaultLogPath());
  const stats = createStats();

  async function executeImageOperation<
    TInput extends { prompt: string; size?: string; quality?: string; outputDir?: string; filename?: string },
  >(args: {
    kind: 'generate' | 'edit';
    input: TInput;
    toolCtx: Pick<ToolContext, 'signal' | 'progress'>;
    prepare: (
      config: ReturnType<typeof requireConfig>,
      signal: AbortSignal,
    ) => PreparedImageRequest | Promise<PreparedImageRequest>;
  }) {
    const { kind, input, toolCtx, prepare } = args;
    const startedAt = Date.now();
    stats.calls++;
    if (kind === 'generate') stats.generateCalls++;
    else stats.editCalls++;
    let deployment: string | undefined;
    let prepared: PreparedImageRequest | undefined;
    try {
      const config = requireConfig(kind === 'generate' ? generateOptions : editOptions);
      deployment = config.deployment;
      const signal = AbortSignal.any([toolCtx.signal, AbortSignal.timeout(config.timeoutMs)]);
      signal.throwIfAborted();
      prepared = await prepare(config, signal);
      await toolCtx.progress({
        title: kind === 'edit' ? 'Editing images with Azure' : 'Generating images with Azure',
      });

      const items = await readResponse(
        await fetch(prepared.url, {
          method: 'POST',
          headers: { 'api-key': config.apiKey, ...prepared.headers },
          body: prepared.body,
          signal,
        }),
      );
      const images = await Promise.all(
        items.map(async (item) => {
          const bytes = await readImage(item, signal);
          return { bytes, format: imageFormat(bytes) };
        }),
      );

      signal.throwIfAborted();
      await toolCtx.progress({ title: 'Saving generated images' });
      const outDir = path.resolve(directory, input.outputDir ?? 'generated-images');
      await mkdir(outDir, { recursive: true });
      const prefix = `${input.filename ?? slugify(input.prompt)}-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
      const saved = await Promise.all(
        images.map(async (image, index) => {
          const file = path.join(outDir, `${prefix}${images.length === 1 ? '' : `-${index + 1}`}.${image.format.ext}`);
          await writeFile(file, image.bytes, { flag: 'wx', signal });
          return {
            file,
            content: {
              type: 'file' as const,
              uri: `data:${image.format.mime};base64,${image.bytes.toString('base64')}`,
              mime: image.format.mime,
              name: file,
            },
          };
        }),
      );
      const files = saved.map((image) => image.file);
      const revised = [...items].reverse().find((item) => item.revised_prompt)?.revised_prompt;
      const totalBytes = images.reduce((total, image) => total + image.bytes.length, 0);
      const durationMs = Date.now() - startedAt;
      stats.generated++;
      stats.generatedMs += durationMs;
      stats.images += images.length;
      stats.totalBytes += totalBytes;
      for (const image of images) bumpCount(stats.formats, image.format.ext);
      stats.lastFiles = files.map((file) => path.basename(file));
      stats.lastGeneratedAt = new Date().toISOString();

      log({
        event: 'generated',
        ...(kind === 'edit' ? { operation: 'edit' } : {}),
        deployment: config.deployment,
        endpoint: prepared.url.origin,
        apiVersion: prepared.url.searchParams.get('api-version') ?? undefined,
        size: input.size ?? DEFAULT_SIZE,
        quality: input.quality,
        ...prepared.logFields,
        n: images.length,
        formats: images.map((image) => image.format.ext),
        files: files.map((file) => path.basename(file)),
        totalBytes,
        durationMs,
      });
      return {
        output: { files, ...(revised ? { revised_prompt: revised } : {}) },
        content: [
          {
            type: 'text' as const,
            text: `${kind === 'edit' ? 'Edited' : 'Generated'} ${files.length} image${files.length === 1 ? '' : 's'}:\n${files.join('\n')}${revised ? `\n\nRevised prompt: ${revised}` : ''}`,
          },
          ...saved.map((image) => image.content),
        ],
      };
    } catch (error) {
      const durationMs = Date.now() - startedAt;
      const fields = failureFields(error, toolCtx.signal);
      stats.failed++;
      bumpCount(stats.failureReasons, typeof fields.reason === 'string' ? fields.reason : 'unexpected');
      if (typeof fields.azureStatus === 'number') {
        bumpCount(
          stats.azureErrors,
          typeof fields.azureCode === 'string' ? `${fields.azureStatus} ${fields.azureCode}` : `${fields.azureStatus}`,
        );
      }
      log({
        event: 'failed',
        ...(kind === 'edit' ? { operation: 'edit', ...prepared?.logFields } : {}),
        deployment,
        ...fields,
        durationMs,
      });
      throw error;
    }
  }

  const generateTool = {
    name: 'azure_imagegen',
    description:
      'Generate and save images with Azure OpenAI GPT-image deployments (images/generations). Requires AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, and AZURE_IMAGE_DEPLOYMENT env vars, or equivalent plugin options. Supports image size, quality, transparency, PNG/JPEG output, and batches of 1–10 images.',
    input: Input,
    output: Output,
    execute: async (input: typeof Input.Type, toolCtx: Pick<ToolContext, 'signal' | 'progress'>) =>
      executeImageOperation({
        kind: 'generate',
        input,
        toolCtx,
        prepare: (config) => {
          const request = generationRequest(config, input);
          return {
            url: request.url,
            body: JSON.stringify(request.body),
            headers: { 'Content-Type': 'application/json' },
            logFields: { background: input.background, outputFormat: input.output_format },
          };
        },
      }),
  };

  const editTool = {
    name: 'azure_imageedit',
    description:
      'Edit existing images with an Azure OpenAI GPT-image deployment (images/edits). Provide one to 16 local PNG/JPEG image paths plus a text instruction; an optional PNG mask limits edits to its transparent areas. Requires AZURE_OPENAI_ENDPOINT, AZURE_OPENAI_API_KEY, and AZURE_IMAGE_DEPLOYMENT env vars, or equivalent plugin options. Supports image size, quality, batches of 1–10 edited images, and input-fidelity control.',
    input: EditInput,
    output: Output,
    execute: async (input: typeof EditInput.Type, toolCtx: Pick<ToolContext, 'signal' | 'progress'>) =>
      executeImageOperation({
        kind: 'edit',
        input,
        toolCtx,
        prepare: async (config, signal) => {
          validateOutputOptions(input);
          const { images, mask } = await readEditImages(directory, input, signal);
          const request = editRequest(config, input, images, mask);
          return {
            url: request.url,
            body: request.body,
            headers: {},
            logFields: {
              inputImages: images.map((image) => image.filename),
              inputFormats: images.map((image) => image.format.ext),
              ...(mask ? { mask: mask.filename } : {}),
              inputFidelity: input.input_fidelity,
              background: input.background,
              outputFormat: input.output_format,
            },
          };
        },
      }),
  };

  return {
    generateTool,
    editTool,
    formatStats: () => formatImageStats(stats, { generate: generateConfig, edit: editConfig }),
  };
}

function isDisabled(options: unknown): boolean {
  if (typeof options !== 'object' || options === null) return false;
  const { enabled } = options as { enabled?: unknown };
  if (enabled === undefined) return false;
  if (typeof enabled !== 'boolean') throw new Error('azure-image: enabled must be a boolean');
  return !enabled;
}

function defaultLogPath(): string {
  return path.join(process.env.XDG_CONFIG_HOME || path.join(homedir(), '.config'), 'opencode', 'azure-image.jsonl');
}

function createMetadataLogger(logPath: string | false): (payload: Record<string, unknown>) => void {
  return (payload) => {
    if (logPath === false) return;
    try {
      mkdirSync(path.dirname(logPath), { recursive: true, mode: 0o700 });
      appendFileSync(logPath, JSON.stringify({ time: new Date().toISOString(), ...payload }) + '\n', {
        encoding: 'utf8',
        mode: 0o600,
      });
    } catch {
      // Observability must not interrupt generation.
    }
  };
}

// Classify a failure for the metadata log without copying error messages,
// which can contain Azure response text.
function failureFields(error: unknown, signal: AbortSignal): Record<string, unknown> {
  if (signal.aborted || (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError'))) {
    return { reason: 'aborted' };
  }
  const message = error instanceof Error ? error.message : '';
  const azure = /^Azure image request failed \((\d{3})(?:, ([A-Za-z0-9_-]+))?\):/u.exec(message);
  if (azure) {
    return {
      reason: 'azure-error',
      azureStatus: Number(azure[1]),
      ...(azure[2] ? { azureCode: azure[2] } : {}),
    };
  }
  if (/^(Missing|Invalid) Azure/u.test(message) || message === 'Azure endpoint must use HTTP or HTTPS') {
    return { reason: 'configuration' };
  }
  if (/^(Invalid image input|Transparent backgrounds|output_compression)/u.test(message))
    return { reason: 'invalid-input' };
  return { reason: 'unexpected' };
}

// In-memory counters behind /azure-image-stats. Like the JSONL metadata log,
// they never hold prompts, keys, image bytes, or Azure error text.
interface ImageStats {
  calls: number;
  generateCalls: number;
  editCalls: number;
  generated: number;
  failed: number;
  generatedMs: number;
  images: number;
  totalBytes: number;
  formats: Map<string, number>;
  failureReasons: Map<string, number>;
  azureErrors: Map<string, number>;
  lastFiles: string[];
  lastGeneratedAt?: string;
}

function createStats(): ImageStats {
  return {
    calls: 0,
    generateCalls: 0,
    editCalls: 0,
    generated: 0,
    failed: 0,
    generatedMs: 0,
    images: 0,
    totalBytes: 0,
    formats: new Map(),
    failureReasons: new Map(),
    azureErrors: new Map(),
    lastFiles: [],
  };
}

function bumpCount(counts: Map<string, number>, key: string): void {
  counts.set(key, (counts.get(key) ?? 0) + 1);
}

function formatCounts(counts: Map<string, number>): string {
  return (
    [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([key, count]) => `${key} ×${count}`)
      .join(', ') || 'none'
  );
}

function formatImageStats(
  stats: ImageStats,
  configs: { generate: ReturnType<typeof requireConfig>; edit: ReturnType<typeof requireConfig> },
): string {
  const avgGenerated = stats.generated > 0 ? Math.round(stats.generatedMs / stats.generated) : 0;
  return [
    '**azure-image stats** (since last plugin reload)',
    `generate: ${configs.generate.deployment} · endpoint: ${parseEndpoint(configs.generate.endpoint).origin}`,
    `edit: ${configs.edit.deployment} · endpoint: ${parseEndpoint(configs.edit.endpoint).origin}`,
    `calls: ${stats.calls} (generate ${stats.generateCalls}, edit ${stats.editCalls}) — generated ${stats.generated} (avg ${avgGenerated}ms) · failed ${stats.failed}`,
    `images: ${stats.images} · ${stats.totalBytes} bytes · formats: ${formatCounts(stats.formats)}`,
    `failures by reason: ${formatCounts(stats.failureReasons)}`,
    `azure errors: ${formatCounts(stats.azureErrors)}`,
    `last generated: ${stats.lastGeneratedAt ? `${stats.lastGeneratedAt} · ${stats.lastFiles.join(', ')}` : 'none'}`,
  ].join('\n');
}

// Per-tool options override the top-level options field by field; anything
// omitted falls back to the top level here and then to environment variables
// inside requireConfig.
function resolveToolOptions(configured: typeof Options.Type, kind: 'generate' | 'edit') {
  const overrides = kind === 'generate' ? configured.azure_imagegen : configured.azure_imageedit;
  return {
    endpoint: overrides?.endpoint ?? configured.endpoint,
    apiKey: overrides?.apiKey ?? configured.apiKey,
    deployment: overrides?.deployment ?? configured.deployment,
    apiVersion: overrides?.apiVersion ?? configured.apiVersion,
    timeoutMs: overrides?.timeoutMs ?? configured.timeoutMs,
  };
}

function requireConfig(options: typeof Options.Type) {
  const endpoint = (options.endpoint ?? process.env.AZURE_OPENAI_ENDPOINT ?? process.env.AZURE_OPENAI_BASE_URL)?.trim();
  const apiKey = (options.apiKey ?? process.env.AZURE_OPENAI_API_KEY ?? process.env.AZURE_IMAGE_API_KEY)?.trim();
  const deployment = (
    options.deployment ??
    process.env.AZURE_IMAGE_DEPLOYMENT ??
    process.env.AZURE_OPENAI_IMAGE_DEPLOYMENT
  )?.trim();

  if (!endpoint) throw new Error('Missing Azure endpoint: set AZURE_OPENAI_ENDPOINT or plugin option `endpoint`');
  if (!apiKey) throw new Error('Missing Azure API key: set AZURE_OPENAI_API_KEY or plugin option `apiKey`');
  if (!deployment)
    throw new Error('Missing Azure image deployment: set AZURE_IMAGE_DEPLOYMENT or plugin option `deployment`');
  parseEndpoint(endpoint);

  return {
    endpoint,
    apiKey,
    deployment,
    apiVersion: (options.apiVersion ?? process.env.AZURE_OPENAI_IMAGE_API_VERSION)?.trim() || undefined,
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
  };
}

function parseEndpoint(endpoint: string): URL {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(
      'Invalid Azure endpoint: set AZURE_OPENAI_ENDPOINT or plugin option `endpoint` to a valid HTTP(S) URL',
    );
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Azure endpoint must use HTTP or HTTPS');
  return url;
}

function imageRequestUrl(config: ReturnType<typeof requireConfig>, operation: 'generations' | 'edits') {
  const url = parseEndpoint(config.endpoint);
  const base = url.pathname.replace(/\/+$/u, '');
  const v1 = base.endsWith('/openai/v1');
  url.pathname = v1
    ? `${base}/images/${operation}`
    : `${base}/openai/deployments/${encodeURIComponent(config.deployment)}/images/${operation}`;
  url.searchParams.set('api-version', config.apiVersion ?? (v1 ? V1_API_VERSION : DEPLOYMENT_API_VERSION));
  return { url, v1 };
}

function validateOutputOptions(input: {
  background?: string;
  output_format?: string;
  output_compression?: number;
}): void {
  if (input.background === 'transparent' && input.output_format === 'jpeg')
    throw new Error('Transparent backgrounds require output_format: "png"');
  if (input.output_compression !== undefined && input.output_format !== 'jpeg')
    throw new Error('output_compression requires output_format: "jpeg"');
}

function generationRequest(config: ReturnType<typeof requireConfig>, input: typeof Input.Type) {
  validateOutputOptions(input);
  const { url, v1 } = imageRequestUrl(config, 'generations');

  return {
    url,
    body: {
      prompt: input.prompt,
      n: input.n ?? 1,
      size: input.size ?? DEFAULT_SIZE,
      model: v1 ? config.deployment : undefined,
      quality: input.quality,
      background: input.background,
      output_format: input.output_format,
      output_compression: input.output_compression,
    },
  };
}

const MAX_EDIT_IMAGE_BYTES = 50 * 1024 * 1024;
const MAX_MASK_BYTES = 4 * 1024 * 1024;

interface EditImageFile {
  bytes: Buffer;
  format: ReturnType<typeof imageFormat>;
  filename: string;
}

function editRequest(
  config: ReturnType<typeof requireConfig>,
  input: typeof EditInput.Type,
  images: EditImageFile[],
  mask: EditImageFile | undefined,
) {
  const { url, v1 } = imageRequestUrl(config, 'edits');
  const body = new FormData();
  if (v1) body.append('model', config.deployment);
  // Azure's documented form uses repeated image[] parts for one or more inputs.
  for (const image of images) {
    body.append('image[]', new Blob([new Uint8Array(image.bytes)], { type: image.format.mime }), image.filename);
  }
  if (mask) body.append('mask', new Blob([new Uint8Array(mask.bytes)], { type: mask.format.mime }), mask.filename);
  body.append('prompt', input.prompt);
  body.append('n', String(input.n ?? 1));
  body.append('size', input.size ?? DEFAULT_SIZE);
  if (input.quality !== undefined) body.append('quality', input.quality);
  if (input.input_fidelity !== undefined) body.append('input_fidelity', input.input_fidelity);
  if (input.background !== undefined) body.append('background', input.background);
  if (input.output_format !== undefined) body.append('output_format', input.output_format);
  if (input.output_compression !== undefined) body.append('output_compression', String(input.output_compression));
  return { url, body };
}

async function readEditImages(
  directory: string,
  input: typeof EditInput.Type,
  signal: AbortSignal,
): Promise<{ images: EditImageFile[]; mask: EditImageFile | undefined }> {
  const images: EditImageFile[] = [];
  for (const [index, imagePath] of input.images.entries()) {
    images.push(await readEditImageFile(directory, imagePath, `images[${index}]`, MAX_EDIT_IMAGE_BYTES, signal));
  }
  const mask = input.mask ? await readEditImageFile(directory, input.mask, 'mask', MAX_MASK_BYTES, signal) : undefined;
  if (mask && mask.format.ext !== 'png') {
    throw new Error(`Invalid image input: mask must be a PNG image (got ${mask.format.ext})`);
  }
  return { images, mask };
}

async function readEditImageFile(
  directory: string,
  filePath: string,
  label: string,
  maxBytes: number,
  signal: AbortSignal,
): Promise<EditImageFile> {
  const resolved = path.resolve(directory, filePath);
  let bytes: Buffer;
  try {
    bytes = await readFile(resolved, { signal });
  } catch (error) {
    if (signal.aborted) throw error;
    throw new Error(`Invalid image input: could not read ${label} (${path.basename(resolved)})`);
  }
  let format: ReturnType<typeof imageFormat>;
  try {
    format = imageFormat(bytes);
  } catch {
    throw new Error(`Invalid image input: ${label} is not a supported PNG or JPEG image`);
  }
  if (format.ext === 'webp') {
    throw new Error(`Invalid image input: ${label} is not a supported PNG or JPEG image`);
  }
  if (bytes.length > maxBytes) {
    throw new Error(`Invalid image input: ${label} exceeds the ${maxBytes}-byte size limit`);
  }
  return { bytes, format, filename: path.basename(resolved) };
}

async function readResponse(response: Response) {
  const text = await response.text();
  const json = Option.getOrUndefined(decodeResponse(text));
  if (!response.ok || json?.error) {
    const requestID = response.headers.get('apim-request-id') ?? response.headers.get('x-ms-request-id');
    const retryAfter = response.headers.get('retry-after');
    throw new Error(
      `Azure image request failed (${response.status}${json?.error?.code ? `, ${json.error.code}` : ''}): ${(json?.error?.message || text || response.statusText).slice(0, MAX_ERROR_DETAIL_LENGTH)}${requestID ? ` [request ID: ${requestID}]` : ''}${response.status === 429 && retryAfter ? ` [Retry-After: ${retryAfter}]` : ''}`,
    );
  }
  if (!json) throw new Error('Azure image request returned malformed JSON or unexpected response data');
  if (!json.data?.length) throw new Error('Azure image request returned no images');
  return json.data;
}

async function readImage(item: typeof AzureImage.Type, signal: AbortSignal) {
  if (item.error)
    throw new Error(
      `Azure image generation failed${item.error.code ? ` (${item.error.code})` : ''}: ${item.error.message || 'Image was not generated'}`,
    );
  if (item.b64_json) return Buffer.from(item.b64_json);
  if (!item.url) throw new Error('Azure image item had neither b64_json nor url');
  const response = await fetch(item.url, { signal });
  if (!response.ok) throw new Error(`Failed to download generated image (${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

function imageFormat(bytes: Buffer) {
  // Inspect the bytes: base64 responses have no MIME header, and URL responses may use application/octet-stream.
  if (bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])))
    return { mime: 'image/png', ext: 'png' };
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { mime: 'image/jpeg', ext: 'jpg' };
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP')
    return { mime: 'image/webp', ext: 'webp' };
  throw new Error('Azure returned empty or unsupported image data (expected PNG, JPEG, or WebP)');
}

function slugify(input: string) {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'image'
  );
}
