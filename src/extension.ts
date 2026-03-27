import * as fs from "fs/promises";
import * as path from "path";
import * as vscode from "vscode";
import postcss from "postcss";
import postcssImport from "postcss-import";
import cssnano from "cssnano";
import { minify as minifyJs } from "terser";
import {
  buildOutputPath,
  buildWorkspaceFileSearch,
  detectKind,
  DEFAULT_WORKSPACE_INCLUDE,
  ExtensionConfig,
  parseGlobList,
  parseSourceMapMode,
  TargetKind
} from "./core";

interface MinifyOutput {
  code: string;
  map?: string;
}

export function activate(context: vscode.ExtensionContext): void {
  const outputChannel = vscode.window.createOutputChannel("Minify CSS/JS");

  const minifyCurrent = vscode.commands.registerCommand(
    "minifyCssJs.minifyCurrentFile",
    async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showErrorMessage("No active file to minify.");
        return;
      }

      const filePath = editor.document.uri.fsPath;
      await minifyOneFile(filePath);
    }
  );

  const minifyWorkspace = vscode.commands.registerCommand(
    "minifyCssJs.minifyWorkspace",
    async () => {
      const config = getConfig();
      const { include, exclude } = buildWorkspaceFileSearch(config);
      const files = await vscode.workspace.findFiles(include, exclude);

      if (files.length === 0) {
        vscode.window.showInformationMessage("No CSS/JS files found to minify.");
        return;
      }

      const picked = await vscode.window.showQuickPick(
        [
          {
            label: "Minify all found files",
            description: `${files.length} files`
          },
          {
            label: "Cancel",
            description: "Abort minification"
          }
        ],
        { placeHolder: "Choose action" }
      );

      if (!picked || picked.label === "Cancel") {
        return;
      }

      let ok = 0;
      let failed = 0;
      const failedFiles: string[] = [];

      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: "Minifying workspace files",
          cancellable: false
        },
        async (progress) => {
          for (let i = 0; i < files.length; i += 1) {
            const uri = files[i];
            progress.report({
              increment: 100 / files.length,
              message: path.basename(uri.fsPath)
            });

            try {
              await minifyOneFile(uri.fsPath, true);
              ok += 1;
            } catch (error) {
              failed += 1;
              const message = error instanceof Error ? error.message : "Unknown minify error";
              failedFiles.push(`${uri.fsPath}: ${message}`);
            }
          }
        }
      );

      const summary = `Minify complete: ${files.length} found, ${ok} succeeded, ${failed} failed.`;
      if (failed > 0) {
        outputChannel.clear();
        outputChannel.appendLine("Minify CSS/JS workspace run");
        outputChannel.appendLine(`Include: ${include}`);
        outputChannel.appendLine(`Exclude: ${exclude}`);
        outputChannel.appendLine(summary);
        outputChannel.appendLine("");
        outputChannel.appendLine("Failed files:");
        for (const failedFile of failedFiles) {
          outputChannel.appendLine(failedFile);
        }
        outputChannel.show(true);
        vscode.window.showWarningMessage(`${summary} See output channel for details.`);
        return;
      }

      vscode.window.showInformationMessage(summary);
    }
  );

  const autoMinifyOnSave = vscode.workspace.onDidSaveTextDocument(async (document) => {
    const filePath = document.uri.fsPath;
    const kind = detectKind(filePath);
    if (!kind) {
      return;
    }

    const config = getConfig();
    if (!config.autoMinifyOnSaveIfMinExists) {
      return;
    }

    const workspaceFolder = vscode.workspace.getWorkspaceFolder(document.uri);
    const outputPath = buildOutputPath(filePath, kind, config, workspaceFolder?.uri.fsPath);
    const minFileExists = await fileExists(outputPath);
    if (!minFileExists) {
      return;
    }

    try {
      await minifyOneFile(filePath, true);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unknown minify error";
      vscode.window.showWarningMessage(
        `Auto minify failed for ${path.basename(filePath)}: ${message}`
      );
    }
  });

  context.subscriptions.push(minifyCurrent, minifyWorkspace, autoMinifyOnSave, outputChannel);
}

export function deactivate(): void {
  // noop
}

async function minifyOneFile(filePath: string, silent = false): Promise<void> {
  const kind = detectKind(filePath);
  if (!kind) {
    if (!silent) {
      vscode.window.showErrorMessage("Only .css and .js files are supported.");
    }
    return;
  }

  const config = getConfig();
  const source = await fs.readFile(filePath, "utf8");
  const workspaceFolder = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(filePath));

  try {
    const outputPath = buildOutputPath(filePath, kind, config, workspaceFolder?.uri.fsPath);
    const generateSourceMap = await shouldGenerateSourceMap(kind, outputPath, config);
    const output =
      kind === "css"
        ? await minifyCss(source, filePath, outputPath, generateSourceMap, config)
        : await minifyJavaScript(source, outputPath, generateSourceMap);

    await fs.mkdir(path.dirname(outputPath), { recursive: true });
    await fs.writeFile(outputPath, output.code, "utf8");

    if (output.map) {
      await fs.writeFile(`${outputPath}.map`, output.map, "utf8");
    }

    if (!silent) {
      const relative = workspaceFolder
        ? path.relative(workspaceFolder.uri.fsPath, outputPath)
        : outputPath;
      vscode.window.showInformationMessage(`Minified file written: ${relative}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown minify error";
    if (!silent) {
      vscode.window.showErrorMessage(`Minify failed for ${path.basename(filePath)}: ${message}`);
    }
    throw error;
  }
}

function getConfig(): ExtensionConfig {
  const cfg = vscode.workspace.getConfiguration("minifyCssJs");

  return {
    outputDirectory: cfg.get<string>("outputDirectory", "").trim(),
    workspaceInclude: parseGlobList(cfg.get("workspaceInclude"), DEFAULT_WORKSPACE_INCLUDE),
    workspaceExclude: parseGlobList(cfg.get("workspaceExclude"), []),
    generateJsSourceMap: parseSourceMapMode(cfg.get("generateJsSourceMap")),
    generateCssSourceMap: parseSourceMapMode(cfg.get("generateCssSourceMap")),
    cssInlineImports: cfg.get<boolean>("cssInlineImports", true),
    autoMinifyOnSaveIfMinExists: cfg.get<boolean>("autoMinifyOnSaveIfMinExists", false)
  };
}

async function minifyCss(
  source: string,
  filePath: string,
  outputPath: string,
  generateSourceMap: boolean,
  config: ExtensionConfig
): Promise<MinifyOutput> {
  const plugins = [];

  if (config.cssInlineImports) {
    plugins.push(postcssImport());
  }

  plugins.push(cssnano());

  const result = await postcss(plugins).process(source, {
    from: filePath,
    to: outputPath,
    map: generateSourceMap
      ? {
          inline: false,
          annotation: `${path.basename(outputPath)}.map`
        }
      : false
  });

  return {
    code: result.css,
    map: result.map?.toString()
  };
}

async function minifyJavaScript(
  source: string,
  outputPath: string,
  generateSourceMap: boolean
): Promise<MinifyOutput> {
  const outBase = path.basename(outputPath);
  const result = await minifyJs({ [outBase]: source }, {
    compress: true,
    mangle: true,
    sourceMap: generateSourceMap
      ? {
          filename: outBase,
          url: `${outBase}.map`
        }
      : false
  });

  if (!result.code) {
    throw new Error("No output generated by terser.");
  }

  return {
    code: result.code,
    map: typeof result.map === "string" ? result.map : undefined
  };
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function shouldGenerateSourceMap(
  kind: TargetKind,
  outputPath: string,
  config: ExtensionConfig
): Promise<boolean> {
  const mode = kind === "css" ? config.generateCssSourceMap : config.generateJsSourceMap;

  if (mode === "yes") {
    return true;
  }

  if (mode === "no") {
    return false;
  }

  return fileExists(`${outputPath}.map`);
}
