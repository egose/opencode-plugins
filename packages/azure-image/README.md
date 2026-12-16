# Azure Image

An OpenCode V2 server plugin that adds the `azure_imagegen` and
`azure_imageedit` tools. `azure_imagegen` calls an Azure OpenAI GPT-image
deployment (`images/generations`) to create images from a prompt;
`azure_imageedit` calls the deployment's `images/edits` operation with one or
more local input images (and an optional mask) to edit them. Both save each
resulting image to disk and return both the file paths and the image itself
as a model-visible attachment. `/azure-image-stats` shows generate/edit call
counts, failures, image/byte totals, and the last generated files for the
current plugin instance.

## Prerequisites

1. OpenCode V2. This package targets `@opencode/plugin` 2.2.7.
2. An Azure OpenAI resource with a **GPT-image deployment** (for example
   `gpt-image-1`). Azure retired DALL-E 3 for new deployments on March 4, 2026;
   use a GPT-image deployment.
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

Plugin `options` take precedence over environment variables. Held values never
leave the OpenCode server process; the model only sees the tool definition.

| Option            | Environment fallback                                           | Description                                                                                                                                                                                                                                                                                                                     |
| ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| `enabled`         | — (default `true`)                                             | `false` loads the plugin as a no-op: `azure_imagegen`, `azure_imageedit`, and the `/azure-image-stats` command are not registered and no other option or credential validation runs, so the package entry (with or without complete configuration) can stay in place while turned off. Flip back to `true` and reload to enable |
| `endpoint`        | `AZURE_OPENAI_ENDPOINT`, then `AZURE_OPENAI_BASE_URL`          | Resource root (`https://<resource>.openai.azure.com`) or a v1 base URL (`.../openai/v1/`)                                                                                                                                                                                                                                       |
| `apiKey`          | `AZURE_OPENAI_API_KEY`, then `AZURE_IMAGE_API_KEY`             | Azure OpenAI API key for the resource                                                                                                                                                                                                                                                                                           |
| `deployment`      | `AZURE_IMAGE_DEPLOYMENT`, then `AZURE_OPENAI_IMAGE_DEPLOYMENT` | GPT-image deployment name                                                                                                                                                                                                                                                                                                       |
| `apiVersion`      | `AZURE_OPENAI_IMAGE_API_VERSION`                               | Defaults to `2025-04-01-preview` for deployment-scoped endpoints, `preview` for v1 endpoints                                                                                                                                                                                                                                    |
| `timeoutMs`       | — (default `300000`)                                           | Shared budget for generation, download, and saving; session cancellation still applies                                                                                                                                                                                                                                          |
| `azure_imagegen`  | —                                                              | Per-tool overrides for `azure_imagegen` (see [Per-tool options](#per-tool-options)); omitted fields fall back to the top-level options, then environment variables                                                                                                                                                              |
| `azure_imageedit` | —                                                              | Per-tool overrides for `azure_imageedit` (see [Per-tool options](#per-tool-options)); omitted fields fall back to the top-level options, then environment variables                                                                                                                                                             |
| `logPath`         | — (default `~/.config/opencode/azure-image.jsonl`)             | Metadata-only JSONL log (see Logging below); an absolute path overrides it, `false` disables logging                                                                                                                                                                                                                            |     |

Use an `https://` endpoint for any remote resource: the plugin also accepts
`http://` (for local proxies and test servers), but a remote plaintext endpoint
would expose the API key in transit.

### Per-tool options

The `azure_imagegen` and `azure_imageedit` options objects override the
top-level options **field by field** for that tool only, so the two tools can
use different resources or deployments. Any of `endpoint`, `apiKey`,
`deployment`, `apiVersion`, and `timeoutMs` may be set per tool; omitted
fields fall back to the top-level option of the same name, then to the
environment variables above. `enabled` and `logPath` remain global.

```jsonc
{
  "options": {
    "endpoint": "https://<shared-resource>.openai.azure.com",
    "apiKey": "{env:AZURE_OPENAI_API_KEY}",
    "deployment": "<fallback-deployment>",
    "azure_imagegen": { "deployment": "<generation-deployment>" },
    "azure_imageedit": {
      "endpoint": "https://<edit-resource>.openai.azure.com",
      "deployment": "<edit-deployment>",
      "timeoutMs": 600000,
    },
  },
}
```

Both tools' resolved configurations are validated when the plugin loads; if
either is incomplete or invalid, neither tool nor the `/azure-image-stats`
command is registered.

## Tools

### `azure_imagegen`

| Input                | Required | Description                                                                                                |
| -------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| `prompt`             | Yes      | Text description of the image to generate                                                                  |
| `size`               | No       | e.g. `1024x1024` (default), `1536x1024`, `1024x1536`, or `auto`; supported values depend on the deployment |
| `n`                  | No       | Number of images, integer 1–10 (default 1)                                                                 |
| `quality`            | No       | `low`, `medium`, or `high` on most deployments; `auto`, `xhigh`, `max` need a supporting deployment        |
| `background`         | No       | `auto` (default) or `transparent`; transparency requires PNG output and a supporting deployment            |
| `output_format`      | No       | `png` (Azure default) or `jpeg`                                                                            |
| `output_compression` | No       | Integer 0–100; requires `output_format: "jpeg"`                                                            |
| `outputDir`          | No       | Absolute path, or relative to the plugin instance's location directory (default `generated-images`)        |
| `filename`           | No       | Filename prefix, ≤120 characters, no directory separators; a timestamp and unique suffix are added         |

### `azure_imageedit`

Edits one or more local images with a text instruction via the deployment's
`images/edits` operation (multipart upload). Input images must be PNG or JPEG
files under 50 MB each (up to 16; WebP inputs are rejected locally); the
optional mask must be a PNG under 4 MB with the same dimensions as the first
input image, and its fully transparent areas mark where to edit.

| Input                | Required | Description                                                                                              |
| -------------------- | -------- | -------------------------------------------------------------------------------------------------------- |
| `prompt`             | Yes      | Text instruction describing how to edit the input image(s)                                               |
| `images`             | Yes      | 1–16 local PNG/JPEG paths to edit, absolute or relative to the session location; each under 50 MB        |
| `mask`               | No       | Local PNG path (under 4 MB) whose transparent areas are edited; same dimensions as the first input image |
| `size`               | No       | Output size, as for `azure_imagegen` (default `1024x1024`)                                               |
| `n`                  | No       | Number of edited images, integer 1–10 (default 1)                                                        |
| `quality`            | No       | GPT-image quality, as for `azure_imagegen`                                                               |
| `input_fidelity`     | No       | `low` (default) or `high`; how strongly input style/features (especially faces) are preserved            |
| `background`         | No       | `auto` or `transparent`; transparency requires PNG output and a supporting deployment                    |
| `output_format`      | No       | `png` or `jpeg` (Azure default `png`)                                                                    |
| `output_compression` | No       | Integer 0–100; requires `output_format: "jpeg"`                                                          |
| `outputDir`          | No       | As for `azure_imagegen`                                                                                  |
| `filename`           | No       | As for `azure_imagegen`                                                                                  |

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
event, deployment, endpoint origin, API version, size/quality/format counts,
output file basenames, total bytes, duration, and — for failures — a reason
category plus Azure status/code when available. Edit entries additionally
record `operation: "edit"`, input image basenames/formats, the mask basename
when used, and input fidelity. Prompts, API keys, image bytes, and Azure
error messages are never logged (input/output paths appear as basenames
only). Set `"logPath": false` to disable logging; logging failures never
interrupt generation. The OpenCode session transcript still records the tool
call itself, as with any tool.

`/azure-image-stats` summarizes the current plugin instance since it last
loaded — the resolved generate/edit deployments and endpoint origins,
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
- Azure validates model-specific capabilities (sizes, qualities, transparency,
  output formats); unsupported combinations fail with the Azure error.
- The generation/edit request, input-file reads and URL downloads, and file
  writes share one timeout budget, so a slow read or download can exhaust the
  time left for saving.
- `outputDir` and the edit tool's `images`/`mask` paths are intentionally
  flexible: relative paths resolve against the plugin instance's location
  directory and absolute paths are accepted, so treat the tools like other
  file-reading/writing tools when setting permissions. Edit inputs are read
  by the server process and uploaded to the configured Azure endpoint.
- `azure_imageedit` accepts only local PNG/JPEG inputs (each under 50 MB, up
  to 16) and an optional PNG mask (under 4 MB); beyond these local format/size
  checks, Azure validates mask dimensions and deployment support for edits,
  masks, input fidelity, sizes, qualities, and output options, and unsupported
  combinations fail with the Azure error.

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
