import JSZip from 'jszip';
import { analyzeCodebase, detectAdapter } from './analyzer';
import type { CodeGraph, SourceFileInput } from './types';

const IGNORE_DIRS = ['node_modules/', '.git/', 'dist/', 'build/', 'target/', '__pycache__/', '.venv/'];

function shouldIgnore(path: string): boolean {
  const norm = path.replace(/\\/g, '/');
  return IGNORE_DIRS.some((dir) => norm.includes(dir));
}

export type ScanProgress = (done: number, total: number, label: string) => void;

export async function ingestZipArchive(file: File, onProgress?: ScanProgress): Promise<CodeGraph> {
  const zip = await JSZip.loadAsync(file);
  const files: SourceFileInput[] = [];

  const entries = Object.values(zip.files).filter((f) => !f.dir && !shouldIgnore(f.name));
  for (const entry of entries) {
    if (!detectAdapter(entry.name)) continue;
    const content = await entry.async('string');
    if (content.length > 250_000) continue;
    files.push({ path: entry.name, content });
    onProgress?.(files.length, Math.min(60, entries.length), `Reading ${entry.name}`);
    if (files.length >= 60) break;
  }

  if (!files.length) {
    throw new Error('No supported source files (.java, .py, .ts, .js, .cbl, .f90) found inside the ZIP archive.');
  }

  const projectName = file.name.replace(/\.zip$/i, '') || 'Uploaded-Archive';
  return analyzeCodebase({
    projectId: `zip-${Date.now()}`,
    projectName,
    description: `Analyzed ${files.length} source files extracted from ${file.name}.`,
    sourceOrigin: 'zip',
    files,
  });
}

export async function ingestLocalFileList(fileList: FileList, onProgress?: ScanProgress): Promise<CodeGraph> {
  const files: SourceFileInput[] = [];
  let rootName = 'Local-Folder';

  for (const file of Array.from(fileList)) {
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    if (shouldIgnore(relPath)) continue;
    if (!detectAdapter(relPath)) continue;
    if (rootName === 'Local-Folder' && relPath.includes('/')) {
      rootName = relPath.split('/')[0];
    }
    const content = await file.text();
    if (content.length > 250_000) continue;
    files.push({ path: relPath, content });
    onProgress?.(files.length, 60, `Reading ${relPath}`);
    if (files.length >= 60) break;
  }

  if (!files.length) {
    throw new Error('No supported source files (.java, .py, .ts, .js, .cbl, .f90) found in the selected folder.');
  }

  return analyzeCodebase({
    projectId: `local-${Date.now()}`,
    projectName: rootName,
    description: `Analyzed ${files.length} source files from local directory "${rootName}".`,
    sourceOrigin: 'local',
    files,
  });
}

export async function ingestGithubRepository(input: string, onProgress?: ScanProgress): Promise<CodeGraph> {
  const cleaned = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');

  const parts = cleaned.split('/');
  if (parts.length < 2) {
    throw new Error('Enter a valid GitHub repository such as "owner/repo" or "https://github.com/owner/repo".');
  }
  const owner = parts[0];
  const repo = parts[1];

  const repoResp = await fetch(`https://api.github.com/repos/${owner}/${repo}`);
  if (!repoResp.ok) {
    throw new Error(`GitHub API returned ${repoResp.status}. Ensure the repository is public and reachable.`);
  }
  const repoMeta = (await repoResp.json()) as { default_branch?: string; description?: string };
  const branch = repoMeta.default_branch || 'main';

  const treeResp = await fetch(
    `https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`
  );
  if (!treeResp.ok) {
    throw new Error(`Could not fetch repository tree (${treeResp.status}).`);
  }
  const treeData = (await treeResp.json()) as {
    tree?: Array<{ path: string; type: string; size?: number }>;
  };

  const candidates = (treeData.tree || [])
    .filter(
      (item) =>
        item.type === 'blob' &&
        !shouldIgnore(item.path) &&
        (item.size || 0) < 120_000 &&
        detectAdapter(item.path) !== null
    )
    .slice(0, 28);

  if (!candidates.length) {
    throw new Error('No supported source files (.java, .py, .ts, .js, .cbl, .f90) found in repository.');
  }

  const files: SourceFileInput[] = [];
  await Promise.all(
    candidates.map(async (item) => {
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(branch)}/${item.path}`;
      const resp = await fetch(rawUrl);
      if (resp.ok) {
        files.push({ path: item.path, content: await resp.text() });
        onProgress?.(files.length, candidates.length, `Reading ${item.path}`);
      }
    })
  );

  if (!files.length) {
    throw new Error('Failed to download source files from GitHub.');
  }

  return analyzeCodebase({
    projectId: `gh-${owner}-${repo}`,
    projectName: `${owner}/${repo}`,
    description: repoMeta.description || `Analyzed ${files.length} files from github.com/${owner}/${repo}.`,
    sourceOrigin: 'github',
    files,
  });
}
