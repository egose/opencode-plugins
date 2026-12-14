# Azure Image

An OpenCode V2 server plugin that adds the `azure_imagegen` tool. The tool
calls an Azure OpenAI GPT-image deployment (`images/generations`), saves each
generated image to disk, and returns both the file paths and the image itself
as a model-visible attachment. `/azure-image-stats` shows generation counts,
failures, image/byte totals, and the last generated files for the current
plugin instance.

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

| Option       | Environment fallback                                           | Description                                                                                                                                                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| `enabled`    | — (default `true`)                                             | `false` loads the plugin as a no-op: `azure_imagegen` and the `/azure-image-stats` command are not registered and no other option or credential validation runs, so the package entry (with or without complete configuration) can stay in place while turned off. Flip back to `true` and reload to enable |
| `endpoint`   | `AZURE_OPENAI_ENDPOINT`, then `AZURE_OPENAI_BASE_URL`          | Resource root (`https://<resource>.openai.azure.com`) or a v1 base URL (`.../openai/v1/`)                                                                                                                                                                                                                   |
| `apiKey`     | `AZURE_OPENAI_API_KEY`, then `AZURE_IMAGE_API_KEY`             | Azure OpenAI API key for the resource                                                                                                                                                                                                                                                                       |
| `deployment` | `AZURE_IMAGE_DEPLOYMENT`, then `AZURE_OPENAI_IMAGE_DEPLOYMENT` | GPT-image deployment name                                                                                                                                                                                                                                                                                   |
| `apiVersion` | `AZURE_OPENAI_IMAGE_API_VERSION`                               | Defaults to `2025-04-01-preview` for deployment-scoped endpoints, `preview` for v1 endpoints                                                                                                                                                                                                                |
| `timeoutMs`  | — (default `300000`)                                           | Shared budget for generation, download, and saving; session cancellation still applies                                                                                                                                                                                                                      |
| `logPath`    | — (default `~/.config/opencode/azure-image.jsonl`)             | Metadata-only JSONL log (see Logging below); an absolute path overrides it, `false` disables logging                                                                                                                                                                                                        |     |

Use an `https://` endpoint for any remote resource: the plugin also accepts
`http://` (for local proxies and test servers), but a remote plaintext endpoint
would expose the API key in transit.

## Tool: `azure_imagegen`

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
category plus Azure status/code when available. Prompts, API keys, image
bytes, and Azure error messages are never logged. Set `"logPath": false` to
disable logging; logging failures never interrupt generation. The OpenCode
session transcript still records the tool call itself, as with any tool.

`/azure-image-stats` summarizes the current plugin instance since it last
loaded — calls, generated/failed counts with average generation time, images,
bytes, formats, failure reasons and Azure statuses/codes, and the last
generated file basenames. These counters are kept in memory (like
secret-guardrail's `/secrets-stats`), not read from the JSONL log, so they
reset on plugin reload.

## Limitations

- Unless `enabled: false`, configuration is validated when the plugin loads: if the endpoint, API key,
  or deployment cannot be resolved from options and the server process
  environment, or the endpoint is not a valid HTTP(S) URL, plugin load fails
  and `azure_imagegen` is not registered. Fix the configuration and reload
  (config-file options reload automatically) or restart the server (for
  environment variables). The per-call check remains as a safety net.
- Azure validates model-specific capabilities (sizes, qualities, transparency,
  output formats); unsupported combinations fail with the Azure error.
- The generation request, URL download, and file writes share one timeout
  budget, so a slow download can exhaust the time left for saving.
- `outputDir` is intentionally flexible: relative paths resolve against the
  plugin instance's location directory and absolute paths are accepted, so
  treat the tool like other file-writing tools when setting permissions.
- There is no prompt or image editing input; reference/edit workflows belong
  to other image tools.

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
