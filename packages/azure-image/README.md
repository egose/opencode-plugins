# Azure Image

An OpenCode V2 server plugin that adds the `azure_imagegen` and
`azure_imageedit` tools for Azure-hosted OpenAI, MAI Image, and Black Forest
Labs FLUX deployments. Generate images from a prompt or edit one or more
local reference images. Both tools save results to disk and return their
paths and image attachments. `/azure-image-stats` shows call counts, failures,
image/byte totals, and the last generated files for the current plugin instance.

## Prerequisites

1. OpenCode V2. This package targets `@opencode/plugin` 2.2.7.
2. An Azure resource with a supported image deployment (for example,
   `gpt-image-1`, `MAI-Image-2.7`, or `FLUX.2-pro`).
3. The endpoint, API key, and deployment name available to the **OpenCode
   server process**, either through plugin `options` (below) or environment
   variables. A working export in a terminal does not necessarily match a
   background server's environment.

## Install and enable

From a local clone, add the package **directory**, not the repository root, to
your existing `opencode.json(c)`:

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": [
    {
      "package": "/absolute/path/opencode-plugins/packages/azure-image",
      "options": {
        "endpoint": "https://<resource>.openai.azure.com",
        "deployment": "<image-deployment-name>",
        // Prefer an env substitution or environment variable over a literal key:
        "apiKey": "{env:AZURE_OPENAI_API_KEY}",
        "timeoutMs": 300000,
      },
    },
  ],
}
```

Omit `options` entirely when the environment variables below are set for the
server process. Configuration changes reload automatically; use `/reload` to
force a reload.

### Install directly from GitHub

Once this package is committed and pushed to the repository's `main` branch,
install it directly from its Git subdirectory without cloning the repository:

```sh
opencode plugin add 'github:egose/opencode-plugins#main::path:packages/azure-image'
```

For project-local configuration, merge the equivalent entry into `plugins`
instead (object form shown to pass options; use the plain string form when
relying on environment variables only):

```jsonc
{
  "$schema": "https://opencode.ai/config.json",
  "plugins": ["github:egose/opencode-plugins#main::path:packages/azure-image"],
}
```

Keep `::path:packages/azure-image` to select this package rather than the
private repository root. The revision after `#` can be a branch, a tag, or a
full commit SHA: branches and tags are re-checked for updates (and
`opencode plugin update` re-resolves them), while full commit SHAs stay pinned.

## Options

Plugin `options` take precedence over environment variables. The OpenCode
server authenticates the requests and keeps API keys out of the tool definition.

| Option            | Environment fallback                                           | Description                                                                                                                                                                                 |
| ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `enabled`         | — (default `true`)                                             | `false` skips validation and registers neither tool nor `/azure-image-stats`. The package and options can stay in the config.                                                               |
| `apiFamily`       | — (default `openai`)                                           | `openai`, `mai`, or `bfl`. See [API families](#api-families).                                                                                                                               |
| `endpoint`        | `AZURE_OPENAI_ENDPOINT`, then `AZURE_OPENAI_BASE_URL`          | Azure resource URL or family-specific base URL.                                                                                                                                             |
| `apiKey`          | `AZURE_OPENAI_API_KEY`, then `AZURE_IMAGE_API_KEY`             | API key for the resource used by the tool.                                                                                                                                                  |
| `deployment`      | `AZURE_IMAGE_DEPLOYMENT`, then `AZURE_OPENAI_IMAGE_DEPLOYMENT` | Deployment name assigned in Azure.                                                                                                                                                          |
| `apiVersion`      | `AZURE_OPENAI_IMAGE_API_VERSION`                               | Defaults to `2025-04-01-preview` for deployment-scoped OpenAI and `preview` for OpenAI v1 and BFL. A full BFL endpoint can supply its own version as the fallback. MAI omits `api-version`. |
| `timeoutMs`       | — (default `300000`)                                           | Total budget for file reads, requests, downloads, and saving. Session cancellation still applies.                                                                                           |
| `azure_imagegen`  | —                                                              | [Per-tool options](#per-tool-options) for generation.                                                                                                                                       |
| `azure_imageedit` | —                                                              | [Per-tool options](#per-tool-options) for editing.                                                                                                                                          |
| `logPath`         | — (default `~/.config/opencode/azure-image.jsonl`)             | Metadata-only JSONL log; an absolute path overrides it and `false` disables logging.                                                                                                        |

Use an `https://` endpoint for any remote resource: the plugin also accepts
`http://` (for local proxies and test servers), but a remote plaintext endpoint
would expose the API key in transit.

### Per-tool options

The `azure_imagegen` and `azure_imageedit` options objects override the
top-level options **field by field**. Both tools accept `apiFamily`, `endpoint`,
`apiKey`, `deployment`, `apiVersion`, and `timeoutMs`. Omitted fields fall back
to the top-level option of the same name, then the environment or default
listed above. `enabled` and `logPath` remain global.

For example, generate with MAI and edit with a FLUX deployment. Each tool
uses the key for its configured resource:

```jsonc
{
  "options": {
    "apiFamily": "mai",
    "endpoint": "https://<foundry-resource>.services.ai.azure.com",
    "apiKey": "{env:AZURE_FOUNDRY_API_KEY}",
    "deployment": "<mai-image-2.7-deployment>",
    "azure_imageedit": {
      "apiFamily": "bfl",
      "endpoint": "https://<flux-resource>.api.cognitive.microsoft.com/providers/blackforestlabs/v1/flux-2-flex",
      "apiKey": "{env:AZURE_FLUX_API_KEY}",
      "deployment": "<flux-2-flex-deployment>",
      "timeoutMs": 600000,
    },
  },
}
```

Both tools' resolved configurations are validated when the plugin loads; if
either is incomplete or invalid, neither tool nor the `/azure-image-stats`
command is registered.

### API families

| `apiFamily`        | Endpoint and capabilities                                                                                                                                                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `openai` (default) | Azure resource root such as `https://<resource>.openai.azure.com` for deployment-scoped routes, or a base URL ending in `/openai/v1`. Uses Azure's OpenAI-compatible Images API.                                                                                                                                                              |
| `mai`              | Foundry resource URL such as `https://<resource>.services.ai.azure.com`; the plugin uses `/mai/v1/images/generations` and `/mai/v1/images/edits`. Generation supports `size` through numeric width and height (at least 768 each). Edits accept up to five references and use the deployment's output dimensions. Both operations return PNG. |
| `bfl`              | Azure resource URL such as `https://<resource>.api.cognitive.microsoft.com`, or the complete BFL model URL. The plugin sends the Azure key as a Bearer credential and uses JSON for generation and editing.                                                                                                                                   |

For `bfl`, supply the full endpoint ending in `/providers/blackforestlabs/v1/<model-path>`
when your deployment has a custom name. With a resource URL, the plugin can
infer the model path from one of the listed model IDs as the deployment name.
The request always uses the configured deployment name as `model`.

| FLUX model ID        | BFL model path     | Edit references |
| -------------------- | ------------------ | --------------- |
| `FLUX.2-flex`        | `flux-2-flex`      | Up to 10        |
| `FLUX.2-pro`         | `flux-2-pro`       | Up to 8         |
| `FLUX.1-Kontext-pro` | `flux-kontext-pro` | One             |
| `FLUX-1.1-pro`       | `flux-pro-1.1`     | Generation only |

Both FLUX.1 models also expose the OpenAI-compatible generation route with a
Foundry `/openai/v1` base URL. Use `bfl` for FLUX.1 Kontext edits. See Microsoft's
[MAI Image](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-mai-image)
and [FLUX](https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-flux)
API guides for model-specific limits.

## Tools

### `azure_imagegen`

| Input                | Required | Description                                                                                                                                                                                              |
| -------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prompt`             | Yes      | Text description of the image to generate                                                                                                                                                                |
| `size`               | No       | e.g. `1024x1024`, `1536x1024`, or `auto`. OpenAI defaults to `1024x1024`. MAI and BFL use deployment defaults when omitted or `auto`. Native FLUX.1 Kontext uses the aspect ratio of the requested size. |
| `n`                  | No       | Number of images (default 1). GPT-image supports up to 10; MAI and BFL support one.                                                                                                                      |
| `quality`            | No       | `low`, `medium`, `high`, `auto`, `xhigh`, or `max` on compatible GPT-image deployments.                                                                                                                  |
| `background`         | No       | `auto` or `transparent`. Transparency requires PNG and a compatible GPT-image or MAI generation deployment.                                                                                              |
| `output_format`      | No       | `png` or `jpeg` for GPT-image and BFL; MAI always returns PNG.                                                                                                                                           |
| `output_compression` | No       | GPT-image only. Integer 0–100; requires `output_format: "jpeg"`.                                                                                                                                         |
| `outputDir`          | No       | Absolute path, or relative to the plugin instance's location directory (default `generated-images`)                                                                                                      |
| `filename`           | No       | Filename prefix, ≤120 characters, no directory separators; a timestamp and unique suffix are added                                                                                                       |

### `azure_imageedit`

Edits one or more local images with a text instruction. The plugin uploads
PNG/JPEG files as multipart data for OpenAI and MAI and base64 in JSON for
BFL. A compatible GPT-image deployment can also accept a PNG mask under 4 MB
with the same dimensions as the first image. Its fully transparent pixels
indicate where to edit.

| Input                | Required | Description                                                                                                                                                                                    |
| -------------------- | -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `prompt`             | Yes      | Text instruction describing how to edit the input image(s)                                                                                                                                     |
| `images`             | Yes      | Local PNG/JPEG paths, absolute or relative to the session location. The plugin caps each file at 50 MiB. GPT-image accepts up to 16; see [API families](#api-families) for MAI and BFL limits. |
| `mask`               | No       | Local PNG mask, for compatible GPT-image deployments.                                                                                                                                          |
| `size`               | No       | As for `azure_imagegen`. Omit when editing with MAI.                                                                                                                                           |
| `n`                  | No       | As for `azure_imagegen`.                                                                                                                                                                       |
| `quality`            | No       | GPT-image quality, as for `azure_imagegen`                                                                                                                                                     |
| `input_fidelity`     | No       | `low` or `high`; how strongly a compatible GPT-image deployment preserves input style and features.                                                                                            |
| `background`         | No       | `auto` or `transparent`; edit transparency requires PNG and a compatible GPT-image deployment.                                                                                                 |
| `output_format`      | No       | As for `azure_imagegen`.                                                                                                                                                                       |
| `output_compression` | No       | As for `azure_imagegen`.                                                                                                                                                                       |
| `outputDir`          | No       | As for `azure_imagegen`                                                                                                                                                                        |
| `filename`           | No       | As for `azure_imagegen`                                                                                                                                                                        |

Output: `{ files: string[], revised_prompt?: string }` plus one file
attachment per image. Returned paths are absolute. Existing files are never
overwritten, and the saved extension/MIME type comes from the actual PNG, JPEG,
or WebP response bytes rather than response headers. When `n > 1` images carry
revised prompts, `revised_prompt` reports the last image's.

Errors include the Azure error code/message (bounded), the request ID
(`apim-request-id`/`x-ms-request-id`), and `Retry-After` on HTTP 429 when
present. Requests are **not automatically retried**: after an ambiguous failure
a retry could pay for a second generation, so the model/user decides.

## Logging

Each tool call appends one metadata-only JSON line to `logPath` (default
`$XDG_CONFIG_HOME/opencode/azure-image.jsonl`, or
`~/.config/opencode/azure-image.jsonl`): timestamp, `generated`/`failed`
event, API family, deployment, endpoint origin, API version (when used),
size/quality/format counts, output file basenames, total bytes, duration, and
for failures, a reason category plus Azure status/code when available. Edit entries additionally
record `operation: "edit"`, input image basenames/formats, the mask basename
when used, and input fidelity. Prompts, API keys, image bytes, and Azure
error messages are never logged (input/output paths appear as basenames
only). Set `"logPath": false` to disable logging; logging failures never
interrupt generation. The OpenCode session transcript still records the tool
call itself, as with any tool.

`/azure-image-stats` summarizes the current plugin instance since it last
loaded — the resolved generate/edit API families, deployments, and endpoint origins,
generate/edit calls, generated/failed counts with average generation
time, images, bytes, formats, failure reasons and Azure statuses/codes, and
the last generated file basenames. These counters are kept in memory (like
secret-guardrail's `/secrets-stats`), not read from the JSONL log, so they
reset on plugin reload.

## Limitations

- Unless `enabled: false`, configuration is validated when the plugin loads: if the endpoint, API key,
  or deployment cannot be resolved for either tool from its per-tool options,
  the top-level options, or the server process environment, or a resolved
  endpoint is not a valid HTTP(S) URL, plugin load fails
  and neither tool nor the `/azure-image-stats` command is registered. Fix the configuration and reload
  (config-file options reload automatically) or restart the server (for
  environment variables). The per-call check remains as a safety net.
- The plugin rejects unsupported MAI/BFL options and excessive reference
  counts before making a request. Azure checks remaining model-specific
  constraints, including supported dimensions and transparency.
- The generation/edit request, input-file reads and URL downloads, and file
  writes share one timeout budget, so a slow read or download can exhaust the
  time left for saving.
- `outputDir` and the edit tool's `images`/`mask` paths are intentionally
  flexible: relative paths resolve against the plugin instance's location
  directory and absolute paths are accepted, so treat the tools like other
  file-reading/writing tools when setting permissions. Edit inputs are read
  by the server process and uploaded to the configured Azure endpoint.

## Development

From the repository root, run `npm ci`, then:

```sh
npm run typecheck --workspace opencode-azure-image
npm test --workspace opencode-azure-image
npm pack --workspace opencode-azure-image --dry-run
```

Tests use a local HTTP server and temporary directories with a synthetic API
key; they do not call Azure and require neither an OpenCode server nor Azure
credentials.
