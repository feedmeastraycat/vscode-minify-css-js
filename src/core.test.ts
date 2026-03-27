import { describe, expect, it } from "vitest";
import {
  buildOutputPath,
  buildWorkspaceFileSearch,
  detectKind,
  parseGlobList,
  parseSourceMapMode
} from "./core";

describe("detectKind", () => {
  it("detects css and js source files", () => {
    expect(detectKind("/tmp/site.css")).toBe("css");
    expect(detectKind("/tmp/app.js")).toBe("js");
  });

  it("ignores already minified files", () => {
    expect(detectKind("/tmp/site.min.css")).toBeNull();
    expect(detectKind("/tmp/app.min.js")).toBeNull();
  });
});

describe("parseSourceMapMode", () => {
  it("supports current string values", () => {
    expect(parseSourceMapMode("yes")).toBe("yes");
    expect(parseSourceMapMode("no")).toBe("no");
    expect(parseSourceMapMode("If exists")).toBe("If exists");
  });

  it("keeps backward compatibility with old values", () => {
    expect(parseSourceMapMode(true)).toBe("yes");
    expect(parseSourceMapMode(false)).toBe("no");
    expect(parseSourceMapMode("ifExists")).toBe("If exists");
  });
});

describe("parseGlobList", () => {
  it("returns trimmed string arrays", () => {
    expect(parseGlobList([" **/*.css ", "", 123], ["fallback"])).toEqual(["**/*.css"]);
  });

  it("falls back when config is missing or empty", () => {
    expect(parseGlobList(undefined, ["fallback"])).toEqual(["fallback"]);
    expect(parseGlobList([], ["fallback"])).toEqual(["fallback"]);
  });
});

describe("buildWorkspaceFileSearch", () => {
  it("uses configured include patterns and default excludes", () => {
    expect(
      buildWorkspaceFileSearch({
        workspaceInclude: ["src/**/*.css"],
        workspaceExclude: []
      })
    ).toEqual({
      include: "src/**/*.css",
      exclude: "{**/*.min.css,**/*.min.js,**/node_modules/**}"
    });
  });

  it("merges additional excludes without duplicates", () => {
    expect(
      buildWorkspaceFileSearch({
        workspaceInclude: ["**/*.css", "**/*.js"],
        workspaceExclude: ["dist/**", "**/*.min.css"]
      })
    ).toEqual({
      include: "{**/*.css,**/*.js}",
      exclude: "{**/*.min.css,**/*.min.js,**/node_modules/**,dist/**}"
    });
  });
});

describe("buildOutputPath", () => {
  it("writes next to the original file by default", () => {
    expect(
      buildOutputPath(
        "/workspace/assets/css/site.css",
        "css",
        { outputDirectory: "" },
        "/workspace"
      )
    ).toBe("/workspace/assets/css/site.min.css");
  });

  it("preserves relative directories when using outputDirectory", () => {
    expect(
      buildOutputPath(
        "/workspace/assets/js/app.js",
        "js",
        { outputDirectory: "minified" },
        "/workspace"
      )
    ).toBe("/workspace/minified/assets/js/app.min.js");
  });
});
