import * as path from "path";

export type TargetKind = "css" | "js";
export type SourceMapMode = "yes" | "no" | "If exists";

export interface ExtensionConfig {
  outputDirectory: string;
  workspaceInclude: string[];
  workspaceExclude: string[];
  generateJsSourceMap: SourceMapMode;
  generateCssSourceMap: SourceMapMode;
  cssInlineImports: boolean;
  autoMinifyOnSaveIfMinExists: boolean;
}

export const DEFAULT_WORKSPACE_INCLUDE = ["**/*.css", "**/*.js"];
export const DEFAULT_WORKSPACE_EXCLUDE = [
  "**/*.min.css",
  "**/*.min.js",
  "**/node_modules/**"
];

export function detectKind(filePath: string): TargetKind | null {
  if (filePath.endsWith(".css") && !filePath.endsWith(".min.css")) {
    return "css";
  }

  if (filePath.endsWith(".js") && !filePath.endsWith(".min.js")) {
    return "js";
  }

  return null;
}

export function parseSourceMapMode(value: unknown): SourceMapMode {
  if (value === true) {
    return "yes";
  }

  if (value === false || value === undefined || value === null) {
    return "no";
  }

  if (value === "yes" || value === "no" || value === "If exists") {
    return value;
  }

  if (value === "ifExists") {
    return "If exists";
  }

  return "no";
}

export function parseGlobList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) {
    return [...fallback];
  }

  const items = value
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);

  if (items.length === 0) {
    return [...fallback];
  }

  return items;
}

export function buildGlobExpression(patterns: string[]): string {
  if (patterns.length === 1) {
    return patterns[0];
  }

  return `{${patterns.join(",")}}`;
}

export function buildWorkspaceFileSearch(config: Pick<ExtensionConfig, "workspaceInclude" | "workspaceExclude">): {
  include: string;
  exclude: string;
} {
  const includePatterns = parseGlobList(config.workspaceInclude, DEFAULT_WORKSPACE_INCLUDE);
  const excludePatterns = [
    ...DEFAULT_WORKSPACE_EXCLUDE,
    ...parseGlobList(config.workspaceExclude, [])
  ].filter((pattern, index, array) => array.indexOf(pattern) === index);

  return {
    include: buildGlobExpression(includePatterns),
    exclude: buildGlobExpression(excludePatterns)
  };
}

export function buildOutputPath(
  filePath: string,
  _kind: TargetKind,
  config: Pick<ExtensionConfig, "outputDirectory">,
  workspaceRoot?: string
): string {
  const parsed = path.parse(filePath);
  const fileName = `${parsed.name}.min${parsed.ext}`;

  if (config.outputDirectory && workspaceRoot) {
    const relDir = path.relative(workspaceRoot, parsed.dir);
    return path.join(workspaceRoot, config.outputDirectory, relDir, fileName);
  }

  return path.join(parsed.dir, fileName);
}
