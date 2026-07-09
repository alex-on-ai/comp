# Comp evidence sync

Synchronizes explicitly approved, PHI-free compliance work into a self-hosted
Comp organization.

The connector supports four controlled inputs:

- Azure DevOps work items become traceable Comp tasks. Azure DevOps remains the
  source of truth; stable markers make reruns update instead of duplicate.
- Approved Git/wiki files are pinned to a ref and SHA-256 review hash. Changed
  content is blocked until the configured hash is intentionally updated.
- Repository evidence contains commit metadata and allowlisted file paths only,
  never source-file contents.
- Azure evidence contains resource inventory and explicitly selected security
  settings only. It excludes logs, secrets, resource contents, and patient data.

`plan` is always read-only. `apply` requires `--yes`. Uploaded documents use
content-addressed names, are never silently deleted, and retry vector processing
when an owned document is still pending or failed.

## Configuration

Copy `config.example.json` outside the repository and fill in the approved
sources. Keep API keys and Azure DevOps PATs out of JSON.

For work items, `azure-devops-rest` supports an Azure DevOps PAT with Work Items
Read permission. A pre-reviewed local JSON snapshot can be used instead:

```json
{
  "source": "file",
  "filePath": "/absolute/path/to/work-items.json",
  "approvedIds": [101, 102]
}
```

The snapshot is an array of normalized objects with `id`, `title`, `state`,
`workItemType`, `tags`, and `url`; `iterationPath` and `changedDate` are optional.

## Run

```sh
export COMP_SYNC_API_KEY='...'
bun tools/comp-evidence-sync/cli.ts plan --config ~/.config/comp-ai/icaredx-comp-sync.json
bun tools/comp-evidence-sync/cli.ts apply --yes --config ~/.config/comp-ai/icaredx-comp-sync.json
```

Only new or changed documents invoke storage/vector processing, which keeps AI
and embedding usage bounded. AccountableHQ remains the official compliance
binder; this connector populates Comp as an internal PHI-free evidence workspace.
